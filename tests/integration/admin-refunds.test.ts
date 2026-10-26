// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { refundBodySchema } from "../../shared/schemas/admin-refunds";
import type { PermissionKey } from "../../shared/constants/permissions";
import { getAdminOrderDetail } from "../../server/services/admin-order-detail.service";
import { listAdminOrders } from "../../server/services/admin-orders.service";
import { adminOrderListQuerySchema } from "../../shared/schemas/admin-orders";
import { getProfileOrder } from "../../server/services/profile-orders.service";
import { refundOrder } from "../../server/services/admin-refunds.service";
import { recordNotificationEvent } from "../../server/services/notification-events.service";
import type { AdminActor } from "../../server/services/authorization";
import { createOrderFactory } from "../fixtures/order-factory";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The Refund panel's server side and the wallet refund (refunds spec "The admin chooses the method", "Wallet
// refund", "Bank transfer"; wallet spec "Wallet refunds are full-order and idempotent"; matrix R1, R9 and R10),
// on real PostgreSQL. The bank transfer's details, encryption and completion are the next slice.
dbSuite("refund panel and wallet refunds", () => {
  const fx = useCatalogFixtures();
  const MEDIA = "https://media.test/perfume-public";
  const SCRATCH = ["notification_outbox", "notifications", "admin_audit_events", "order_refunds", "refund_destinations", "wallet_ledger_entries", "wallet_holds", "wallet_accounts", "order_cancellation_requests", "order_state_history", "order_items", "orders"];
  const shared = createOrderFactory(fx.q);

  beforeEach(async () => {
    for (const key of ["issue-refunds", "view-orders", "review-cancellation-requests"]) await fx.q("INSERT INTO permissions (key) VALUES ($1) ON CONFLICT DO NOTHING", [key]);
  });
  afterEach(async () => {
    for (const table of SCRATCH) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  const actorOf = (userId: string, permissions: PermissionKey[] = ["view-orders", "issue-refunds"], isSuper = false): AdminActor => ({ userId, isSuper, permissions, has: (key) => permissions.includes(key) });
  const ctx = (actor: AdminActor) => ({ actorUserId: actor.userId, correlationId: "req-1" });
  const refund = (actor: AdminActor, orderId: string, method: "wallet" | "bank_transfer" = "wallet", expectedState = "cancelled") =>
    refundOrder({ db: fx.db, mediaBaseUrl: MEDIA }, actor, ctx(actor), orderId, refundBodySchema.parse({ method, expectedState }));
  const outbox = () => fx.q("SELECT event_key, tokens FROM notification_outbox ORDER BY created_at, id");
  const audit = () => fx.q("SELECT action, entity_type, entity_id, change_summary, reason FROM admin_audit_events ORDER BY created_at, id");
  const stateOf = async (orderId: string) => (await fx.q("SELECT state FROM orders WHERE id = $1", [orderId]))[0].state as string;
  const credits = (orderId: string) => fx.q("SELECT amount_toman, balance_after_toman, idempotency_key, actor_user_id FROM wallet_ledger_entries WHERE order_id = $1 AND type = 'refund_credit'", [orderId]);
  const raiseRefundItem = (orderId: string, number: number, amount: number) =>
    fx.db.transaction((tx) => recordNotificationEvent(tx, { kind: "attention", type: "refund.awaiting_completion", ids: { orderId }, tokens: { orderNumber: number, amount } }));

  /** A cancelled order that was paid (refund pending), its buyer and a reviewer-admin who is not the buyer. */
  const setup = async (options: { state?: "cancelled" | "shipped" | "delivered" | "paid" | "processing" | "pending_payment" | "expired" | "refunded"; paid?: boolean } = {}) => {
    const buyer = await shared.user();
    const state = options.state ?? "cancelled";
    const order = await shared.order({ userId: buyer, state, ...(options.paid === false ? { paidAt: null } : state === "cancelled" ? { paidAt: new Date() } : {}) });
    const admin = actorOf(await shared.user());
    return { buyer, order, admin };
  };

  describe("the wallet refund (R1)", () => {
    it("credits the whole payable total once, completes the row, refunds the order, queues the SMS, resolves the item and audits", async () => {
      const { buyer, order, admin } = await setup();
      await raiseRefundItem(order.id, order.orderNumber, order.payableTotalToman);
      const result = await refund(admin, order.id);
      expect(result).toMatchObject({ orderId: order.id, state: "refunded", refund: { method: "wallet", amountToman: order.payableTotalToman, completed: true } });
      expect(await stateOf(order.id)).toBe("refunded");
      expect(await credits(order.id)).toEqual([{ amount_toman: String(order.payableTotalToman), balance_after_toman: String(order.payableTotalToman), idempotency_key: `refund:${order.id}`, actor_user_id: admin.userId }]);
      const [wallet] = await fx.q("SELECT posted_balance_toman, held_total_toman FROM wallet_accounts WHERE user_id = $1", [buyer]);
      expect(wallet).toEqual({ posted_balance_toman: String(order.payableTotalToman), held_total_toman: "0" });
      const [row] = await fx.q("SELECT method, amount_toman, refund_destination_id, approved_by, completed_by, completed_at, wallet_ledger_entry_id FROM order_refunds WHERE order_id = $1", [order.id]);
      expect(row).toMatchObject({ method: "wallet", amount_toman: String(order.payableTotalToman), refund_destination_id: null, approved_by: admin.userId, completed_by: admin.userId });
      expect(row.completed_at).not.toBeNull();
      expect(row.wallet_ledger_entry_id).not.toBeNull();
      const [history] = await fx.q("SELECT from_state, to_state, actor_type, actor_user_id, reason FROM order_state_history WHERE order_id = $1", [order.id]);
      expect(history).toEqual({ from_state: "cancelled", to_state: "refunded", actor_type: "admin", actor_user_id: admin.userId, reason: "Refund to wallet" });
      expect((await outbox()).map((r) => r.event_key)).toEqual(["order.refund_completed"]);
      expect((await fx.q("SELECT resolved_at FROM notifications WHERE type = 'refund.awaiting_completion'"))[0].resolved_at).not.toBeNull();
      expect(await audit()).toEqual([{ action: "refund.wallet", entity_type: "order", entity_id: order.id, change_summary: { amountToman: order.payableTotalToman, refundId: expect.any(String) }, reason: null }]);
    });

    it("adds to a balance the shopper already has", async () => {
      const { buyer, order, admin } = await setup();
      await createWalletFactory(fx.q).account({ userId: buyer, postedBalanceToman: 5_000 });
      await refund(admin, order.id);
      expect((await credits(order.id))[0]).toMatchObject({ balance_after_toman: String(5_000 + order.payableTotalToman) });
      expect((await fx.q("SELECT posted_balance_toman FROM wallet_accounts WHERE user_id = $1", [buyer]))[0].posted_balance_toman).toBe(String(5_000 + order.payableTotalToman));
    });

    it("a repeated submit answers the same result and never posts a second credit", async () => {
      const { order, admin } = await setup();
      const first = await refund(admin, order.id);
      const second = await refund(admin, order.id);
      expect(second).toEqual(first);
      expect(await credits(order.id)).toHaveLength(1);
      expect(await fx.q("SELECT 1 FROM order_refunds")).toHaveLength(1);
      expect(await fx.q("SELECT 1 FROM order_state_history WHERE to_state = 'refunded'")).toHaveLength(1);
      expect(await audit()).toHaveLength(1);
      expect(await outbox()).toHaveLength(1);
    });

    it("parallel submits, by one admin or two, post exactly one credit", async () => {
      const { order, admin } = await setup();
      const other = actorOf(await shared.user());
      const results = await Promise.allSettled([refund(admin, order.id), refund(admin, order.id), refund(other, order.id)]);
      expect(results.filter((r) => r.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
      for (const r of results.filter((r) => r.status === "rejected") as PromiseRejectedResult[]) expect(r.reason).toMatchObject({ statusCode: 409 });
      expect(await credits(order.id)).toHaveLength(1);
      expect(await stateOf(order.id)).toBe("refunded");
      expect(await fx.q("SELECT 1 FROM order_refunds")).toHaveLength(1);
      expect(await audit()).toHaveLength(1);
    });

    it("keeps the wallet's counters in step with its ledger", async () => {
      const { buyer, order, admin } = await setup();
      await refund(admin, order.id);
      const [sum] = await fx.q("SELECT coalesce(sum(amount_toman), 0)::text AS total FROM wallet_ledger_entries");
      const [wallet] = await fx.q("SELECT posted_balance_toman FROM wallet_accounts WHERE user_id = $1", [buyer]);
      expect(wallet.posted_balance_toman).toBe(sum.total);
    });
  });

  describe("who may refund what (R9, R10)", () => {
    it("refuses the admin who bought the order, super included, and writes nothing", async () => {
      const f = shared;
      const adminId = await f.user();
      const order = await f.order({ userId: adminId, state: "cancelled", paidAt: new Date() });
      for (const isSuper of [false, true]) {
        const own = actorOf(adminId, ["view-orders", "issue-refunds"], isSuper);
        await expect(refund(own, order.id)).rejects.toMatchObject({ statusCode: 403, data: { code: "own_order" } });
        await expect(refund(own, order.id, "bank_transfer")).rejects.toMatchObject({ statusCode: 403, data: { code: "own_order" } });
        const detail = await getAdminOrderDetail({ db: fx.db, mediaBaseUrl: MEDIA }, own, order.id);
        expect(detail.refund).toMatchObject({ canIssue: false, ownOrder: true });
      }
      expect(await stateOf(order.id)).toBe("cancelled");
      expect(await fx.q("SELECT 1 FROM order_refunds")).toEqual([]);
      expect(await credits(order.id)).toEqual([]);
    });

    it("needs issue-refunds, and an unknown order is 404", async () => {
      const { order, admin } = await setup();
      const viewer = actorOf(admin.userId, ["view-orders"]);
      await expect(refund(viewer, order.id)).rejects.toMatchObject({ statusCode: 403 });
      await expect(refund(admin, "00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ statusCode: 404 });
      expect(await stateOf(order.id)).toBe("cancelled");
    });

    it("warns for a disabled purchaser but still allows the wallet refund", async () => {
      const { buyer, order, admin } = await setup();
      await fx.q("UPDATE users SET status = 'disabled' WHERE id = $1", [buyer]);
      const detail = await getAdminOrderDetail({ db: fx.db, mediaBaseUrl: MEDIA }, admin, order.id);
      expect(detail.refund).toMatchObject({ purchaserDisabled: true, canIssue: true });
      await expect(refund(admin, order.id)).resolves.toMatchObject({ state: "refunded" });
      expect(await credits(order.id)).toHaveLength(1);
    });

    it("refuses shipped, delivered, unpaid cancelled and every other state with 409 invalid_transition", async () => {
      for (const options of [{ state: "shipped" }, { state: "delivered" }, { state: "cancelled", paid: false }, { state: "paid" }, { state: "processing" }, { state: "pending_payment" }, { state: "expired" }] as const) {
        const { order, admin } = await setup(options);
        for (const method of ["wallet", "bank_transfer"] as const) {
          await expect(refund(admin, order.id, method, options.state)).rejects.toMatchObject({ statusCode: 409, data: { code: "invalid_transition", current: { state: options.state } } });
        }
        expect(await credits(order.id)).toEqual([]);
      }
      expect(await fx.q("SELECT 1 FROM order_refunds")).toEqual([]);
      expect(await outbox()).toEqual([]);
      expect(await audit()).toEqual([]);
    });

    it("refuses a page that showed another state (expectedState)", async () => {
      const { order, admin } = await setup();
      await expect(refund(admin, order.id, "wallet", "paid")).rejects.toMatchObject({ statusCode: 409, data: { code: "invalid_transition", current: { state: "cancelled" } } });
      expect(await credits(order.id)).toEqual([]);
    });

    it("validates the body: a known method and a known state", () => {
      expect(refundBodySchema.safeParse({ method: "cash", expectedState: "cancelled" }).success).toBe(false);
      expect(refundBodySchema.safeParse({ method: "wallet" }).success).toBe(false);
      expect(refundBodySchema.safeParse({ method: "wallet", expectedState: "cancelled", amountToman: 1 }).success).toBe(false);
      expect(refundBodySchema.safeParse({ method: "bank_transfer", expectedState: "cancelled" }).success).toBe(true);
    });
  });

  describe("choosing a bank transfer", () => {
    it("creates the row without a destination, queues the details-needed SMS, keeps the order cancelled and audits", async () => {
      const { order, admin } = await setup();
      await raiseRefundItem(order.id, order.orderNumber, order.payableTotalToman);
      const result = await refund(admin, order.id, "bank_transfer");
      expect(result).toMatchObject({ orderId: order.id, state: "cancelled", refund: { method: "bank_transfer", amountToman: order.payableTotalToman, completed: false } });
      const [row] = await fx.q("SELECT method, amount_toman, refund_destination_id, approved_by, completed_at FROM order_refunds WHERE order_id = $1", [order.id]);
      expect(row).toEqual({ method: "bank_transfer", amount_toman: String(order.payableTotalToman), refund_destination_id: null, approved_by: admin.userId, completed_at: null });
      expect(await stateOf(order.id)).toBe("cancelled");
      expect(await credits(order.id)).toEqual([]);
      expect((await outbox()).map((r) => r.event_key)).toEqual(["order.refund_details_needed"]);
      // The admin's "refund awaiting completion" item stays open until the transfer is recorded.
      expect((await fx.q("SELECT resolved_at FROM notifications WHERE type = 'refund.awaiting_completion'"))[0].resolved_at).toBeNull();
      expect(await audit()).toEqual([{ action: "refund.choose_bank_transfer", entity_type: "order", entity_id: order.id, change_summary: { amountToman: order.payableTotalToman, refundId: expect.any(String) }, reason: null }]);
    });

    it("shows the shopper Refund details needed, in the list and the dialog, and the admin the refund flag", async () => {
      const { buyer, order, admin } = await setup();
      await refund(admin, order.id, "bank_transfer");
      const profile = await getProfileOrder({ db: fx.db, userId: buyer, orderId: order.id, mediaBaseUrl: MEDIA });
      expect(profile.paymentLabel).toBe("refund_details_needed");
      expect(profile.flags.needsRefundDestination).toBe(true);
      const list = await listAdminOrders({ db: fx.db }, adminOrderListQuerySchema.parse({}));
      expect(list.items[0]!.flags).toEqual(["refund-pending", "refund-details-needed"]);
    });

    it("a repeated choice answers the same row; switching method here is refused (the switch is its own action)", async () => {
      const { order, admin } = await setup();
      const first = await refund(admin, order.id, "bank_transfer");
      expect(await refund(admin, order.id, "bank_transfer")).toEqual(first);
      await expect(refund(admin, order.id, "wallet")).rejects.toMatchObject({ statusCode: 409, data: { code: "invalid_transition", current: { state: "cancelled" } } });
      expect(await fx.q("SELECT 1 FROM order_refunds")).toHaveLength(1);
      expect(await outbox()).toHaveLength(1);
      expect(await audit()).toHaveLength(1);
      expect(await credits(order.id)).toEqual([]);
    });

    it("a bank choice on a completed wallet refund is 409 refund_already_completed", async () => {
      const { order, admin } = await setup();
      await refund(admin, order.id);
      await expect(refund(admin, order.id, "bank_transfer", "refunded")).rejects.toMatchObject({ statusCode: 409, data: { code: "refund_already_completed" } });
    });
  });

  describe("the panel's read model", () => {
    it("is absent until a paid order is cancelled, then offers the choice with the whole payable total", async () => {
      const paid = await setup({ state: "paid" });
      expect((await getAdminOrderDetail({ db: fx.db, mediaBaseUrl: MEDIA }, paid.admin, paid.order.id)).refund).toBeNull();
      const unpaid = await setup({ state: "cancelled", paid: false });
      expect((await getAdminOrderDetail({ db: fx.db, mediaBaseUrl: MEDIA }, unpaid.admin, unpaid.order.id)).refund).toBeNull();
      const { order, admin } = await setup();
      const detail = await getAdminOrderDetail({ db: fx.db, mediaBaseUrl: MEDIA }, admin, order.id);
      expect(detail.refund).toMatchObject({ status: "choose", method: null, amountToman: order.payableTotalToman, canIssue: true, ownOrder: false, purchaserDisabled: false, completedAt: null, destination: null, canSwitchToWallet: false, canRecordTransfer: false });
      expect(detail.flags).toContain("refund-pending");
    });

    it("walks through awaiting details, details added and completed; a viewer without issue-refunds cannot act", async () => {
      const { order, admin } = await setup();
      await refund(admin, order.id, "bank_transfer");
      const read = (actor: AdminActor) => getAdminOrderDetail({ db: fx.db, mediaBaseUrl: MEDIA }, actor, order.id);
      expect((await read(admin)).refund).toMatchObject({ status: "awaiting_details", method: "bank_transfer", canIssue: true });
      expect((await read(actorOf(admin.userId, ["view-orders"]))).refund).toMatchObject({ status: "awaiting_details", canIssue: false });
      const destination = (await fx.q("INSERT INTO refund_destinations (user_id, kind, envelope) VALUES ($1,'iban',$2) RETURNING id", [order.userId, Buffer.from("x")]))[0].id;
      await fx.q("UPDATE order_refunds SET refund_destination_id = $1 WHERE order_id = $2", [destination, order.id]);
      expect((await read(admin)).refund).toMatchObject({ status: "details_added", method: "bank_transfer" });
    });

    it("shows a completed wallet refund with its date", async () => {
      const { order, admin } = await setup();
      await refund(admin, order.id);
      const detail = await getAdminOrderDetail({ db: fx.db, mediaBaseUrl: MEDIA }, admin, order.id);
      expect(detail.refund).toMatchObject({ status: "completed", method: "wallet", amountToman: order.payableTotalToman, completedAt: expect.any(String), canIssue: false });
      expect(detail.state).toBe("refunded");
    });
  });
});
