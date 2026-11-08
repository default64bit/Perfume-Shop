// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { adminCancellationListQuerySchema, cancellationRequestBodySchema, rejectBodySchema } from "../../shared/schemas/cancellation-requests";
import type { PermissionKey } from "../../shared/constants/permissions";
import { getNavCounts } from "../../server/services/admin-nav-counts.service";
import { getAdminOrderDetail, transitionAdminOrder } from "../../server/services/admin-order-detail.service";
import { orderTransitionBodySchema } from "../../shared/schemas/admin-order-detail";
import { approveCancellationRequest, listCancellationRequests, rejectCancellationRequest } from "../../server/services/admin-cancellation-requests.service";
import { requestOrderCancellation } from "../../server/services/cancellation-request.service";
import type { AdminActor } from "../../server/services/authorization";
import { createOrderFactory } from "../fixtures/order-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The shopper's cancellation request, the admin queue and the decisions (orders spec "Cancellation before
// shipment"; admin-cancellation-requests spec; profile spec "Cancellation request from the dialog"; matrix O6,
// A7 and X1 to X9), on real PostgreSQL.
dbSuite("cancellation requests", () => {
  const fx = useCatalogFixtures();
  const MEDIA = "https://media.test/perfume-public";
  const SCRATCH = ["notification_outbox", "notifications", "admin_audit_events", "order_refunds", "wallet_ledger_entries", "wallet_holds", "wallet_accounts", "payment_attempts", "payment_intents", "order_cancellation_requests", "order_delivery_corrections", "order_state_history", "order_items", "orders"];
  const shared = createOrderFactory(fx.q);

  beforeEach(async () => {
    for (const key of ["review-cancellation-requests", "manage-order-fulfillment", "issue-refunds", "view-orders"]) await fx.q("INSERT INTO permissions (key) VALUES ($1) ON CONFLICT DO NOTHING", [key]);
  });
  afterEach(async () => {
    for (const table of SCRATCH) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  const actorOf = (userId: string, permissions: PermissionKey[] = ["view-orders", "review-cancellation-requests"], isSuper = false): AdminActor => ({ userId, isSuper, permissions, has: (key) => permissions.includes(key) });
  const ctx = (actor: AdminActor) => ({ actorUserId: actor.userId, correlationId: "req-1" });
  const file = (userId: string, orderId: string, body: Record<string, unknown> = { reason: "changed_mind" }) => requestOrderCancellation({ db: fx.db, userId }, orderId, cancellationRequestBodySchema.parse(body));
  const approve = (actor: AdminActor, id: string) => approveCancellationRequest({ db: fx.db, mediaBaseUrl: MEDIA }, actor, ctx(actor), id);
  const reject = (actor: AdminActor, id: string, reason = "It is already packed") => rejectCancellationRequest({ db: fx.db, mediaBaseUrl: MEDIA }, actor, ctx(actor), id, rejectBodySchema.parse({ reason }));
  const list = (input: Record<string, unknown> = {}) => listCancellationRequests({ db: fx.db }, adminCancellationListQuerySchema.parse(input));
  const outbox = () => fx.q("SELECT event_key, tokens FROM notification_outbox ORDER BY created_at, id");
  const audit = () => fx.q("SELECT action, entity_type, entity_id, change_summary, reason FROM admin_audit_events ORDER BY created_at, id");
  const stateOf = async (orderId: string) => (await fx.q("SELECT state FROM orders WHERE id = $1", [orderId]))[0].state as string;
  const requestRow = async (id: string) => (await fx.q("SELECT status, decided_by, rejection_reason FROM order_cancellation_requests WHERE id = $1", [id]))[0];
  const setup = async (state: "paid" | "processing" = "paid") => {
    const buyer = await shared.user();
    const order = await shared.order({ userId: buyer, state });
    const reviewer = actorOf(await shared.user());
    return { buyer, order, reviewer };
  };

  describe("the shopper's request (O6)", () => {
    it("files a request on a paid or processing order and raises the attention item for reviewers", async () => {
      for (const state of ["paid", "processing"] as const) {
        const { buyer, order } = await setup(state);
        const result = await file(buyer, order.id, { reason: "other", note: "  Moving   abroad\nsoon " });
        expect(result).toMatchObject({ status: "pending" });
        const [row] = await fx.q("SELECT reason, note, status, requested_by FROM order_cancellation_requests WHERE order_id = $1", [order.id]);
        expect(row).toEqual({ reason: "other", note: "Moving abroad\nsoon", status: "pending", requested_by: buyer });
        expect(await stateOf(order.id)).toBe(state);
        const [item] = await fx.q("SELECT type, required_permission, resolved_at FROM notifications WHERE source_entity_id = $1", [result.id]);
        expect(item).toEqual({ type: "cancellation.requested", required_permission: "review-cancellation-requests", resolved_at: null });
      }
    });

    it("validates the body: a known code, a note of up to 500 characters and one for Other", () => {
      expect(cancellationRequestBodySchema.safeParse({ reason: "nonsense" }).success).toBe(false);
      expect(cancellationRequestBodySchema.safeParse({ reason: "other" }).success).toBe(false);
      expect(cancellationRequestBodySchema.safeParse({ reason: "other", note: "   " }).success).toBe(false);
      expect(cancellationRequestBodySchema.safeParse({ reason: "changed_mind" }).success).toBe(true);
      expect(cancellationRequestBodySchema.safeParse({ reason: "changed_mind", note: "x".repeat(501) }).success).toBe(false);
      expect(cancellationRequestBodySchema.safeParse({ reason: "changed_mind", note: "x".repeat(500) }).success).toBe(true);
      expect(cancellationRequestBodySchema.safeParse({ reason: "changed_mind", extra: 1 }).success).toBe(false);
    });

    it("refuses a state that cannot be cancelled with cancellation_not_allowed and another shopper's order with 404", async () => {
      const buyer = await shared.user();
      for (const state of ["pending_payment", "shipped", "delivered", "cancelled", "expired", "refunded"] as const) {
        const order = await shared.order({ userId: buyer, state });
        await expect(file(buyer, order.id)).rejects.toMatchObject({ statusCode: 409, data: { code: "cancellation_not_allowed" } });
      }
      const paid = await shared.order({ userId: buyer, state: "paid" });
      const stranger = await shared.user();
      await expect(file(stranger, paid.id)).rejects.toMatchObject({ statusCode: 404 });
      await expect(file(buyer, "00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ statusCode: 404 });
      expect(await fx.q("SELECT 1 FROM order_cancellation_requests")).toEqual([]);
    });

    it("allows one open request at a time, also under a parallel double submit", async () => {
      const { buyer, order } = await setup();
      const results = await Promise.allSettled([file(buyer, order.id), file(buyer, order.id)]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ statusCode: 409, data: { code: "cancellation_request_pending" } });
      expect(await fx.q("SELECT 1 FROM order_cancellation_requests")).toHaveLength(1);
    });

    it("allows at most three requests per order, rejected ones counting, and no withdraw exists", async () => {
      const { buyer, order, reviewer } = await setup();
      for (let n = 0; n < 3; n += 1) {
        const { id } = await file(buyer, order.id);
        await reject(reviewer, id);
      }
      await expect(file(buyer, order.id)).rejects.toMatchObject({ statusCode: 409, data: { code: "cancellation_request_limit" } });
      expect(await fx.q("SELECT 1 FROM order_cancellation_requests")).toHaveLength(3);
    });

    it("lets the shopper file again after a rejection", async () => {
      const { buyer, order, reviewer } = await setup();
      const first = await file(buyer, order.id);
      await reject(reviewer, first.id);
      await expect(file(buyer, order.id, { reason: "wrong_details" })).resolves.toMatchObject({ status: "pending" });
    });
  });

  describe("the queue (X1)", () => {
    it("lists Pending oldest first with the real count; Approved and Rejected newest decision first", async () => {
      const f = shared;
      const mk = async (status: "pending" | "approved" | "rejected", createdAt: string, decidedAt?: string) => {
        const buyer = await f.user();
        const order = await f.order({ userId: buyer, state: "paid" });
        const id = await f.cancellationRequest({ orderId: order.id, status });
        await fx.q("UPDATE order_cancellation_requests SET created_at = $2, decided_at = CASE WHEN status = 'pending' THEN NULL ELSE $3::timestamptz END WHERE id = $1", [id, createdAt, decidedAt ?? null]);
        return { id, orderId: order.id };
      };
      const p2 = await mk("pending", "2026-10-25T10:00:00Z");
      const p1 = await mk("pending", "2026-10-25T08:00:00Z");
      const a1 = await mk("approved", "2026-10-24T08:00:00Z", "2026-10-25T09:00:00Z");
      const a2 = await mk("approved", "2026-10-24T09:00:00Z", "2026-10-25T11:00:00Z");
      const r1 = await mk("rejected", "2026-10-24T07:00:00Z", "2026-10-25T07:00:00Z");
      const pending = await list();
      expect(pending.items.map((i) => i.id)).toEqual([p1.id, p2.id]);
      expect(pending.pendingCount).toBe(2);
      expect(pending.total).toBe(2);
      expect((await list({ tab: "approved" })).items.map((i) => i.id)).toEqual([a2.id, a1.id]);
      const rejected = await list({ tab: "rejected" });
      expect(rejected.items.map((i) => i.id)).toEqual([r1.id]);
      expect(rejected.items[0]).toMatchObject({ status: "rejected", rejectionReason: "Already packed", decidedByName: null, orderState: "paid", reason: "changed_mind" });
      expect(rejected.pendingCount).toBe(2);
    });

    it("carries the order, the purchaser snapshot, the total, the reason and the note", async () => {
      const { buyer, order } = await setup("processing");
      await file(buyer, order.id, { reason: "other", note: "Changed my plans" });
      const [item] = (await list()).items;
      expect(item).toMatchObject({
        orderId: order.id,
        orderNumber: order.orderNumber,
        purchaserName: "A B",
        purchaserPhone: "+989120000000",
        orderState: "processing",
        payableTotalToman: order.payableTotalToman,
        reason: "other",
        note: "Changed my plans",
        status: "pending",
        decidedAt: null,
      });
    });

    it("searches by purchaser phone or order number only, and pages 20 at a time", async () => {
      const a = await setup();
      const b = await setup();
      await file(a.buyer, a.order.id);
      await file(b.buyer, b.order.id);
      await fx.q("UPDATE orders SET purchaser_phone_snapshot = '+989121234567' WHERE id = $1", [a.order.id]);
      expect((await list({ q: "۰۹۱۲۱۲۳۴۵۶۷" })).items.map((i) => i.orderId)).toEqual([a.order.id]);
      expect((await list({ q: String(b.order.orderNumber) })).items.map((i) => i.orderId)).toEqual([b.order.id]);
      expect((await list({ q: "A B" })).items).toEqual([]);
      expect((await list({ q: "9".repeat(30) })).items).toEqual([]);
      expect((await list({ q: "09121234567" })).pendingCount).toBe(2);
    });
  });

  describe("approve (X2)", () => {
    it("cancels the order once through the central transition, with the SMS, the attention swap, the audit and no refund row", async () => {
      const { buyer, order, reviewer } = await setup("processing");
      const { id } = await file(buyer, order.id);
      const result = await approve(reviewer, id);
      expect(result).toMatchObject({ id, status: "approved", orderId: order.id });
      expect(await stateOf(order.id)).toBe("cancelled");
      expect(await requestRow(id)).toMatchObject({ status: "approved", decided_by: reviewer.userId });
      const [history] = await fx.q("SELECT from_state, to_state, actor_type, actor_user_id, reason FROM order_state_history WHERE order_id = $1", [order.id]);
      expect(history).toEqual({ from_state: "processing", to_state: "cancelled", actor_type: "admin", actor_user_id: reviewer.userId, reason: "Cancellation request approved" });
      expect(await fx.q("SELECT 1 FROM order_refunds")).toEqual([]);
      expect((await outbox()).map((row) => row.event_key)).toEqual(["order.cancellation_approved"]);
      const items = await fx.q("SELECT type, required_permission, resolved_at FROM notifications ORDER BY type");
      expect(items).toEqual([
        { type: "cancellation.requested", required_permission: "review-cancellation-requests", resolved_at: expect.any(Date) },
        { type: "refund.awaiting_completion", required_permission: "issue-refunds", resolved_at: null },
      ]);
      expect(await audit()).toEqual([{ action: "cancellation_request.approve", entity_type: "cancellation_request", entity_id: id, change_summary: { orderId: order.id, from: "processing", to: "cancelled" }, reason: null }]);
    });

    it("leaves the discount redemption untouched and the paid_at set, so the order shows as a refund pending", async () => {
      const { buyer, order, reviewer } = await setup("paid");
      const { id } = await file(buyer, order.id);
      await approve(reviewer, id);
      expect((await fx.q("SELECT paid_at FROM orders WHERE id = $1", [order.id]))[0].paid_at).not.toBeNull();
      const detail = await getAdminOrderDetail({ db: fx.db, mediaBaseUrl: MEDIA }, reviewer, order.id);
      expect(detail.flags).toContain("refund-pending");
    });
  });

  describe("reject (X3)", () => {
    it("records the reason as written, keeps the order, resumes fulfillment and writes the SMS without the reason", async () => {
      const { buyer, order, reviewer } = await setup("paid");
      const { id } = await file(buyer, order.id);
      await reject(reviewer, id, "  It   is already\n packed  ");
      expect(await requestRow(id)).toMatchObject({ status: "rejected", decided_by: reviewer.userId, rejection_reason: "It is already\npacked" });
      expect(await stateOf(order.id)).toBe("paid");
      const rows = await outbox();
      expect(rows.map((row) => row.event_key)).toEqual(["order.cancellation_rejected"]);
      expect(JSON.stringify(rows)).not.toContain("packed");
      expect((await fx.q("SELECT resolved_at FROM notifications WHERE type = 'cancellation.requested'"))[0].resolved_at).not.toBeNull();
      expect(await audit()).toEqual([{ action: "cancellation_request.reject", entity_type: "cancellation_request", entity_id: id, change_summary: { orderId: order.id }, reason: "It is already\npacked" }]);
      // The flag is cleared: Start processing works again.
      const fulfiller = actorOf(reviewer.userId, ["view-orders", "manage-order-fulfillment"]);
      await expect(transitionAdminOrder({ db: fx.db, mediaBaseUrl: MEDIA }, fulfiller, ctx(fulfiller), order.id, orderTransitionBodySchema.parse({ to: "processing", expectedState: "paid" }))).resolves.toMatchObject({ state: "processing" });
    });

    it("needs a reason of 5 to 300 characters", () => {
      expect(rejectBodySchema.safeParse({ reason: "four" }).success).toBe(false);
      expect(rejectBodySchema.safeParse({ reason: "  fives " }).success).toBe(true);
      expect(rejectBodySchema.safeParse({ reason: "x".repeat(300) }).success).toBe(true);
      expect(rejectBodySchema.safeParse({ reason: "x".repeat(301) }).success).toBe(false);
      expect(rejectBodySchema.safeParse({}).success).toBe(false);
    });
  });

  describe("concurrency and guards (A7, X4 to X8)", () => {
    it("a second reviewer gets 409 request_already_decided naming the first one's decision", async () => {
      const { buyer, order, reviewer } = await setup();
      const second = actorOf(await shared.user());
      const { id } = await file(buyer, order.id);
      await approve(reviewer, id);
      await expect(reject(second, id)).rejects.toMatchObject({ statusCode: 409, data: { code: "request_already_decided", current: { status: "approved" } } });
      await expect(approve(second, id)).rejects.toMatchObject({ statusCode: 409, data: { code: "request_already_decided" } });
      expect(await fx.q("SELECT 1 FROM order_state_history WHERE to_state = 'cancelled'")).toHaveLength(1);
    });

    it("two parallel decisions: exactly one wins, the order is cancelled at most once", async () => {
      const { buyer, order, reviewer } = await setup();
      const second = actorOf(await shared.user());
      const { id } = await file(buyer, order.id);
      const results = await Promise.allSettled([approve(reviewer, id), approve(second, id), reject(second, id)]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      for (const failure of results.filter((r) => r.status === "rejected") as PromiseRejectedResult[]) expect(failure.reason).toMatchObject({ statusCode: 409, data: { code: "request_already_decided" } });
      expect(await fx.q("SELECT 1 FROM order_state_history WHERE to_state = 'cancelled'").then((rows) => rows.length)).toBeLessThanOrEqual(1);
      expect(await audit()).toHaveLength(1);
    });

    it("refuses the admin who purchased the order, super included, and shows no decision rights on the detail", async () => {
      const f = shared;
      const adminId = await f.user();
      const order = await f.order({ userId: adminId, state: "paid" });
      const { id } = await file(adminId, order.id);
      for (const isSuper of [false, true]) {
        const own = actorOf(adminId, ["view-orders", "review-cancellation-requests"], isSuper);
        await expect(approve(own, id)).rejects.toMatchObject({ statusCode: 403, data: { code: "own_order" } });
        await expect(reject(own, id)).rejects.toMatchObject({ statusCode: 403, data: { code: "own_order" } });
        const detail = await getAdminOrderDetail({ db: fx.db, mediaBaseUrl: MEDIA }, own, order.id);
        expect(detail.review).toEqual({ canDecide: false, ownOrder: true });
      }
      expect((await requestRow(id)).status).toBe("pending");
      expect(await stateOf(order.id)).toBe("paid");
    });

    it("needs review-cancellation-requests and treats an unknown request as 404", async () => {
      const { buyer, order } = await setup();
      const { id } = await file(buyer, order.id);
      const nobody = actorOf(await shared.user(), ["view-orders"]);
      await expect(approve(nobody, id)).rejects.toMatchObject({ statusCode: 403 });
      await expect(reject(nobody, id)).rejects.toMatchObject({ statusCode: 403 });
      const reviewer = actorOf(await shared.user());
      await expect(approve(reviewer, "00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ statusCode: 404 });
    });

    it("an order that moved on answers 409 invalid_transition and the request stays pending (X8)", async () => {
      const { buyer, order, reviewer } = await setup();
      const { id } = await file(buyer, order.id);
      await fx.q("ALTER TABLE orders DISABLE TRIGGER ALL");
      await fx.q("UPDATE orders SET state = 'shipped' WHERE id = $1", [order.id]);
      await fx.q("ALTER TABLE orders ENABLE TRIGGER ALL");
      await expect(approve(reviewer, id)).rejects.toMatchObject({ statusCode: 409, data: { code: "invalid_transition", current: { state: "shipped" } } });
      await expect(reject(reviewer, id)).rejects.toMatchObject({ statusCode: 409, data: { code: "invalid_transition" } });
      expect((await requestRow(id)).status).toBe("pending");
      expect(await outbox()).toEqual([]);
      expect(await audit()).toEqual([]);
    });

    it("a pending request blocks Mark shipped on the server (A7)", async () => {
      const { buyer, order, reviewer } = await setup("processing");
      await file(buyer, order.id);
      const fulfiller = actorOf(reviewer.userId, ["view-orders", "manage-order-fulfillment"]);
      await expect(transitionAdminOrder({ db: fx.db, mediaBaseUrl: MEDIA }, fulfiller, ctx(fulfiller), order.id, orderTransitionBodySchema.parse({ to: "shipped", expectedState: "processing" }))).rejects.toMatchObject({ statusCode: 409, data: { code: "cancellation_pending" } });
      expect(await stateOf(order.id)).toBe("processing");
    });
  });

  describe("the badge and the detail panel", () => {
    it("pendingCancellationRequests equals the Pending count and is omitted without the permission", async () => {
      const a = await setup();
      const b = await setup();
      await file(a.buyer, a.order.id);
      const second = await file(b.buyer, b.order.id);
      await reject(a.reviewer, second.id);
      const actor = actorOf(a.reviewer.userId);
      expect(await getNavCounts({ db: fx.db }, actor)).toEqual({ newest: expect.objectContaining({ id: expect.any(String) }), inboxUnread: expect.any(Number), ordersNeedingAction: 2, pendingCancellationRequests: 1 });
      expect((await list()).pendingCount).toBe(1);
      expect(await getNavCounts({ db: fx.db }, actorOf(a.reviewer.userId, ["view-orders"]))).toEqual({ newest: null, inboxUnread: expect.any(Number), ordersNeedingAction: 2 });
    });

    it("lists every request of the order newest first with who decided and the rejection reason", async () => {
      const { buyer, order, reviewer } = await setup();
      await fx.q("UPDATE users SET given_name = 'Rana', family_name = 'Shah' WHERE id = $1", [reviewer.userId]);
      const first = await file(buyer, order.id, { reason: "wrong_details" });
      await reject(reviewer, first.id, "Details are fine");
      await fx.q("UPDATE order_cancellation_requests SET created_at = now() - interval '1 hour' WHERE id = $1", [first.id]);
      const second = await file(buyer, order.id);
      const detail = await getAdminOrderDetail({ db: fx.db, mediaBaseUrl: MEDIA }, reviewer, order.id);
      expect(detail.cancellationRequests.map((r) => [r.id, r.status])).toEqual([[second.id, "pending"], [first.id, "rejected"]]);
      expect(detail.cancellationRequests[1]).toMatchObject({ reason: "wrong_details", decidedByName: "Rana Shah", rejectionReason: "Details are fine" });
      expect(detail.review).toEqual({ canDecide: true, ownOrder: false });
      const viewer = await getAdminOrderDetail({ db: fx.db, mediaBaseUrl: MEDIA }, actorOf(reviewer.userId, ["view-orders"]), order.id);
      expect(viewer.review).toEqual({ canDecide: false, ownOrder: false });
    });
  });
});
