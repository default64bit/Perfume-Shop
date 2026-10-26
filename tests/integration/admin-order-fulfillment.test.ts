// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { orderTransitionBodySchema, orderTrackingBodySchema, deliveryCorrectionBodySchema } from "../../shared/schemas/admin-order-detail";
import { getAdminOrderDetail, transitionAdminOrder, updateOrderTracking, correctOrderDelivery } from "../../server/services/admin-order-detail.service";
import { recordNotificationEvent } from "../../server/services/notification-events.service";
import type { AdminActor } from "../../server/services/authorization";
import type { PermissionKey } from "../../shared/constants/permissions";
import { createOrderFactory } from "../fixtures/order-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The admin order detail read and the fulfillment actions (admin-orders spec "Order detail layout", "Fulfillment
// actions", "Pre-shipment delivery correction", "Concurrency and audit"; orders spec; matrix A6, A8 to A11, A16),
// on real PostgreSQL.
dbSuite("admin order detail and fulfillment", () => {
  const fx = useCatalogFixtures();
  const MEDIA = "https://media.test/perfume-public";

  const SCRATCH = ["notification_outbox", "notifications", "admin_audit_events", "payment_reconciliation_cases", "order_refunds", "refund_destinations", "wallet_ledger_entries", "wallet_holds", "wallet_accounts", "payment_attempts", "payment_intents", "order_cancellation_requests", "order_delivery_corrections", "order_state_history", "order_items", "orders"];
  afterEach(async () => {
    for (const table of SCRATCH) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  // One factory for the file: its users get distinct phone numbers only within one factory.
  const shared = createOrderFactory(fx.q);
  const factory = () => shared;
  const actorOf = (userId: string, permissions: PermissionKey[] = ["view-orders", "manage-order-fulfillment"]): AdminActor => ({ userId, isSuper: false, permissions, has: (key) => permissions.includes(key) });
  const deps = () => ({ db: fx.db, mediaBaseUrl: MEDIA });
  const ctx = (actor: AdminActor) => ({ actorUserId: actor.userId, correlationId: "req-1" });
  const move = (actor: AdminActor, orderId: string, to: "processing" | "shipped" | "delivered", expectedState: string, trackingCode?: string) =>
    transitionAdminOrder(deps(), actor, ctx(actor), orderId, orderTransitionBodySchema.parse({ to, expectedState, trackingCode }));
  const outbox = () => fx.q("SELECT event_key, locale, recipient, tokens FROM notification_outbox ORDER BY created_at, id");
  const audit = () => fx.q("SELECT action, entity_type, entity_id, change_summary, reason FROM admin_audit_events ORDER BY created_at, id");
  const stateOf = async (orderId: string) => (await fx.q("SELECT state FROM orders WHERE id = $1", [orderId]))[0].state as string;

  async function setup(state: Parameters<ReturnType<typeof factory>["order"]>[0] extends infer O ? (O extends { state?: infer S } ? S : never) : never = "paid") {
    const f = factory();
    const adminId = await f.user();
    const order = await f.order({ state });
    return { f, order, admin: actorOf(adminId) };
  }
  const raiseAwaiting = async (orderId: string, orderNumber: number) => {
    await fx.q("INSERT INTO permissions (key) VALUES ('manage-order-fulfillment') ON CONFLICT DO NOTHING");
    await raise(orderId, orderNumber);
  };
  const raise = (orderId: string, orderNumber: number) =>
    fx.db.transaction((tx) => recordNotificationEvent(tx, { kind: "attention", type: "order.awaiting_processing", ids: { orderId }, tokens: { orderNumber, amount: 150 } }));

  describe("the fulfillment path (A6)", () => {
    it("Start processing moves paid to processing, records the admin in the history and resolves the awaiting-processing item", async () => {
      const { order, admin } = await setup("paid");
      await raiseAwaiting(order.id, order.orderNumber);
      const result = await move(admin, order.id, "processing", "paid");
      expect(result).toMatchObject({ state: "processing" });
      expect(await stateOf(order.id)).toBe("processing");
      const history = await fx.q("SELECT from_state, to_state, actor_type, actor_user_id, correlation_id FROM order_state_history WHERE order_id = $1", [order.id]);
      expect(history).toEqual([{ from_state: "paid", to_state: "processing", actor_type: "admin", actor_user_id: admin.userId, correlation_id: "req-1" }]);
      const [item] = await fx.q("SELECT resolved_at FROM notifications");
      expect(item.resolved_at).not.toBeNull();
      expect(await audit()).toEqual([{ action: "order.start_processing", entity_type: "order", entity_id: order.id, change_summary: { from: "paid", to: "processing" }, reason: null }]);
      expect(await outbox()).toEqual([]);
    });

    it("Mark shipped stores the tracking code (digits normalized) and writes the shipped SMS with it in the same transaction", async () => {
      const { order, admin } = await setup("processing");
      await move(admin, order.id, "shipped", "processing", " ۱۲۳abc-45 ");
      expect(await stateOf(order.id)).toBe("shipped");
      expect((await fx.q("SELECT tracking_code FROM orders WHERE id = $1", [order.id]))[0].tracking_code).toBe("123abc-45");
      expect(await outbox()).toEqual([{ event_key: "order.shipped", locale: "fa", recipient: "+989120000000", tokens: [String(order.orderNumber).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!), "123abc-45"] }]);
      expect((await audit())[0]).toMatchObject({ action: "order.ship", change_summary: { from: "processing", to: "shipped", trackingCode: "123abc-45" } });
    });

    it("Mark shipped without a code sends the untracked variant and stores no code", async () => {
      const { order, admin } = await setup("processing");
      await move(admin, order.id, "shipped", "processing");
      expect((await outbox()).map((row) => row.event_key)).toEqual(["order.shipped_untracked"]);
      expect((await fx.q("SELECT tracking_code FROM orders WHERE id = $1", [order.id]))[0].tracking_code).toBeNull();
      expect((await audit())[0]).toMatchObject({ action: "order.ship", change_summary: { from: "processing", to: "shipped", trackingCode: null } });
    });

    it("Mark delivered writes the delivered SMS", async () => {
      const { order, admin } = await setup("shipped");
      await move(admin, order.id, "delivered", "shipped");
      expect(await stateOf(order.id)).toBe("delivered");
      expect((await outbox()).map((row) => row.event_key)).toEqual(["order.delivered"]);
      expect((await audit())[0]).toMatchObject({ action: "order.deliver" });
    });

    it("refuses paid to shipped and leaves the order, history, outbox and audit untouched", async () => {
      const { order, admin } = await setup("paid");
      await expect(move(admin, order.id, "shipped", "paid")).rejects.toMatchObject({ statusCode: 409, data: { code: "invalid_transition", current: { state: "paid" } } });
      expect(await stateOf(order.id)).toBe("paid");
      expect(await fx.q("SELECT 1 FROM order_state_history")).toEqual([]);
      expect(await outbox()).toEqual([]);
      expect(await audit()).toEqual([]);
    });

    it("refuses a stranger without the permission and an unknown order", async () => {
      const { order } = await setup("paid");
      const viewer = actorOf(await factory().user(), ["view-orders"]);
      await expect(move(viewer, order.id, "processing", "paid")).rejects.toMatchObject({ statusCode: 403 });
      const admin = actorOf(await factory().user());
      await expect(move(admin, "00000000-0000-4000-8000-000000000000", "processing", "paid")).rejects.toMatchObject({ statusCode: 404 });
      expect(await stateOf(order.id)).toBe("paid");
    });
  });

  describe("two admins, one transition (A8)", () => {
    it("answers 409 invalid_transition with the current state when the page was stale", async () => {
      const { order, admin } = await setup("paid");
      await move(admin, order.id, "processing", "paid");
      await expect(move(admin, order.id, "processing", "paid")).rejects.toMatchObject({ statusCode: 409, data: { code: "invalid_transition", current: { state: "processing" } } });
      // The same action sent with a fresh expectedState but a target the state no longer allows is refused too.
      await expect(move(admin, order.id, "processing", "processing")).rejects.toMatchObject({ statusCode: 409, data: { code: "invalid_transition" } });
      expect(await fx.q("SELECT 1 FROM order_state_history")).toHaveLength(1);
    });

    it("lets exactly one of two parallel presses win and writes one history row, one audit event", async () => {
      const { order, admin } = await setup("processing");
      const results = await Promise.allSettled([move(admin, order.id, "shipped", "processing", "AA1"), move(admin, order.id, "shipped", "processing", "BB2")]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect(rejected.reason).toMatchObject({ statusCode: 409, data: { code: "invalid_transition" } });
      expect(await fx.q("SELECT 1 FROM order_state_history")).toHaveLength(1);
      expect(await outbox()).toHaveLength(1);
      expect(await audit()).toHaveLength(1);
    });
  });

  describe("a pending cancellation request (A7 server side)", () => {
    it("blocks Start processing and Mark shipped with 409 cancellation_pending but allows a correction and a tracking edit", async () => {
      const { f, order, admin } = await setup("paid");
      await f.cancellationRequest({ orderId: order.id, status: "pending" });
      await expect(move(admin, order.id, "processing", "paid")).rejects.toMatchObject({ statusCode: 409, data: { code: "cancellation_pending" } });
      expect(await stateOf(order.id)).toBe("paid");
      await correctOrderDelivery(deps(), admin, ctx(admin), order.id, deliveryCorrectionBodySchema.parse(correction({ city: "Shiraz" })));
      expect(await fx.q("SELECT 1 FROM order_delivery_corrections")).toHaveLength(1);

      const shipping = await setup("processing");
      await shipping.f.cancellationRequest({ orderId: shipping.order.id, status: "pending" });
      await expect(move(shipping.admin, shipping.order.id, "shipped", "processing")).rejects.toMatchObject({ statusCode: 409, data: { code: "cancellation_pending" } });
    });
  });

  describe("the tracking code (A9)", () => {
    const parse = (trackingCode: string | null) => orderTrackingBodySchema.parse({ trackingCode });

    it("is validated: trimmed, Persian digits normalized, 1 to 50 letters, digits or hyphens", () => {
      expect(parse(" ۱۲-ab ").trackingCode).toBe("12-ab");
      expect(parse("   ").trackingCode).toBeNull();
      expect(parse(null).trackingCode).toBeNull();
      expect(orderTrackingBodySchema.safeParse({ trackingCode: "a b" }).success).toBe(false);
      expect(orderTrackingBodySchema.safeParse({ trackingCode: "a_b" }).success).toBe(false);
      expect(orderTrackingBodySchema.safeParse({ trackingCode: "x".repeat(51) }).success).toBe(false);
      expect(orderTrackingBodySchema.safeParse({ trackingCode: "x".repeat(50) }).success).toBe(true);
      expect(orderTransitionBodySchema.safeParse({ to: "shipped", expectedState: "processing", trackingCode: "bad code" }).success).toBe(false);
      expect(orderTransitionBodySchema.safeParse({ to: "delivered", expectedState: "shipped", trackingCode: "ABC" }).success).toBe(false);
      expect(orderTransitionBodySchema.safeParse({ to: "cancelled", expectedState: "paid" }).success).toBe(false);
    });

    it("an edit on a shipped order is audited with the old and new code and sends no SMS", async () => {
      const { order, admin } = await setup("processing");
      await move(admin, order.id, "shipped", "processing", "OLD1");
      const before = (await outbox()).length;
      await updateOrderTracking(deps(), admin, ctx(admin), order.id, parse("NEW2"));
      expect((await fx.q("SELECT tracking_code FROM orders WHERE id = $1", [order.id]))[0].tracking_code).toBe("NEW2");
      expect(await outbox()).toHaveLength(before);
      expect((await audit()).at(-1)).toMatchObject({ action: "order.update_tracking", entity_id: order.id, change_summary: { old: "OLD1", new: "NEW2" } });
    });

    it("works on a delivered order, can remove the code, and a no-op writes nothing", async () => {
      const { order, admin } = await setup("delivered");
      await updateOrderTracking(deps(), admin, ctx(admin), order.id, parse("ZZ9"));
      await updateOrderTracking(deps(), admin, ctx(admin), order.id, parse("ZZ9"));
      await updateOrderTracking(deps(), admin, ctx(admin), order.id, parse(null));
      expect((await fx.q("SELECT tracking_code FROM orders WHERE id = $1", [order.id]))[0].tracking_code).toBeNull();
      expect((await audit()).map((row) => row.action)).toEqual(["order.update_tracking", "order.update_tracking"]);
      expect(await outbox()).toEqual([]);
    });

    it("is refused before shipment and without the permission", async () => {
      const { order, admin } = await setup("processing");
      await expect(updateOrderTracking(deps(), admin, ctx(admin), order.id, parse("A1"))).rejects.toMatchObject({ statusCode: 409, data: { code: "invalid_transition", current: { state: "processing" } } });
      const shipped = await setup("shipped");
      const viewer = actorOf(shipped.admin.userId, ["view-orders"]);
      await expect(updateOrderTracking(deps(), viewer, ctx(viewer), shipped.order.id, parse("A1"))).rejects.toMatchObject({ statusCode: 403 });
    });
  });

  function correction(overrides: Record<string, unknown> = {}) {
    return {
      recipientGivenName: "Mina",
      recipientFamilyName: "Karimi",
      recipientPhone: "09123334455",
      province: "Tehran",
      city: "Tehran",
      postalCode: "۱۲۳۴۵۶۷۸۹۰",
      addressText: "Valiasr street, new number 12",
      reason: "Shopper called about a typo",
      ...overrides,
    };
  }

  describe("the pre-shipment delivery correction (A10)", () => {
    it("writes one correction row with the full destination and reason, an audit event without the address, and no SMS", async () => {
      const { order, admin } = await setup("paid");
      await correctOrderDelivery(deps(), admin, ctx(admin), order.id, deliveryCorrectionBodySchema.parse(correction()));
      const rows = await fx.q("SELECT corrected_by, reason, delivery_province, delivery_city, delivery_postal_code, delivery_address_text, recipient_phone, recipient_given_name, recipient_family_name FROM order_delivery_corrections");
      expect(rows).toEqual([
        { corrected_by: admin.userId, reason: "Shopper called about a typo", delivery_province: "Tehran", delivery_city: "Tehran", delivery_postal_code: "1234567890", delivery_address_text: "Valiasr street, new number 12", recipient_phone: "+989123334455", recipient_given_name: "Mina", recipient_family_name: "Karimi" },
      ]);
      expect(await outbox()).toEqual([]);
      const [event] = await audit();
      expect(event).toMatchObject({ action: "order.correct_delivery", entity_id: order.id, reason: "Shopper called about a typo" });
      expect(JSON.stringify(event!.change_summary)).not.toContain("Valiasr");
      expect(event!.change_summary).toEqual({ fields: ["recipientGivenName", "recipientFamilyName", "recipientPhone", "addressText"] });
      // Lines, prices and totals are untouched.
      expect((await fx.q("SELECT payable_total_toman, delivery_address_text FROM orders WHERE id = $1", [order.id]))[0]).toEqual({ payable_total_toman: String(order.payableTotalToman), delivery_address_text: "street" });
    });

    it("works on processing, refuses shipped, delivered and pending states, and refuses without the permission", async () => {
      const processing = await setup("processing");
      await correctOrderDelivery(deps(), processing.admin, ctx(processing.admin), processing.order.id, deliveryCorrectionBodySchema.parse(correction()));
      for (const state of ["shipped", "delivered", "pending_payment", "cancelled"] as const) {
        const other = await setup(state);
        await expect(correctOrderDelivery(deps(), other.admin, ctx(other.admin), other.order.id, deliveryCorrectionBodySchema.parse(correction()))).rejects.toMatchObject({ statusCode: 409, data: { code: "invalid_transition", current: { state } } });
      }
      const viewer = actorOf(processing.admin.userId, ["view-orders"]);
      await expect(correctOrderDelivery(deps(), viewer, ctx(viewer), processing.order.id, deliveryCorrectionBodySchema.parse(correction({ city: "Qom" })))).rejects.toMatchObject({ statusCode: 403 });
      expect(await fx.q("SELECT 1 FROM order_delivery_corrections")).toHaveLength(1);
    });

    it("validates the reason (3 to 500) and the fields, and refuses a correction that changes nothing", async () => {
      expect(deliveryCorrectionBodySchema.safeParse(correction({ reason: "ab" })).success).toBe(false);
      expect(deliveryCorrectionBodySchema.safeParse(correction({ reason: "x".repeat(501) })).success).toBe(false);
      expect(deliveryCorrectionBodySchema.safeParse(correction({ reason: "x".repeat(500) })).success).toBe(true);
      expect(deliveryCorrectionBodySchema.safeParse(correction({ postalCode: "123" })).success).toBe(false);
      expect(deliveryCorrectionBodySchema.safeParse(correction({ recipientPhone: "021123" })).success).toBe(false);
      expect(deliveryCorrectionBodySchema.safeParse(correction({ recipientGivenName: " " })).success).toBe(false);
      const f = factory();
      const admin = actorOf(await f.user());
      const order = await f.order({ state: "paid", recipient: { givenName: "X", familyName: "Y" } });
      const same = deliveryCorrectionBodySchema.parse(correction({ recipientGivenName: "X", recipientFamilyName: "Y", recipientPhone: "09120000001", addressText: "street", postalCode: "1234567890" }));
      await expect(correctOrderDelivery(deps(), admin, ctx(admin), order.id, same)).rejects.toMatchObject({ statusCode: 400, data: { code: "validation_failed" } });
    });

    it("keeps the checkout snapshot and every earlier correction readable; the detail shows the newest as the active destination", async () => {
      const { order, admin } = await setup("paid");
      await correctOrderDelivery(deps(), admin, ctx(admin), order.id, deliveryCorrectionBodySchema.parse(correction({ city: "Shiraz", reason: "first fix" })));
      await correctOrderDelivery(deps(), admin, ctx(admin), order.id, deliveryCorrectionBodySchema.parse(correction({ city: "Qom", reason: "second fix" })));
      const detail = await getAdminOrderDetail(deps(), admin, order.id);
      expect(detail.delivery.original).toMatchObject({ city: "Tehran", addressText: "street", recipientPhone: "+989120000001" });
      expect(detail.delivery.active).toMatchObject({ city: "Qom", recipientGivenName: "Mina" });
      expect(detail.delivery.corrections.map((c) => [c.reason, c.destination.city])).toEqual([["second fix", "Qom"], ["first fix", "Shiraz"]]);
      expect(detail.flags).toContain("delivery-corrected");
    });
  });

  describe("the detail read", () => {
    it("carries every section for a paid order and server-computed allowed actions", async () => {
      const f = factory();
      const adminId = await f.user();
      const order = await f.order({ state: "paid", lines: [{ quantity: 2, unitPriceToman: 500 }, { quantity: 1, unitPriceToman: 100 }], deliveryChargeToman: 40 });
      const admin = actorOf(adminId);
      const detail = await getAdminOrderDetail(deps(), admin, order.id);
      expect(detail).toMatchObject({
        id: order.id,
        orderNumber: order.orderNumber,
        state: "paid",
        flags: [],
        giftWrap: { selected: false, feeToman: 0 },
        customer: { givenName: "A", familyName: "B", phone: "+989120000000", telephone: null, disabled: false },
        summary: { merchandiseToman: 1100, discount: null, giftWrapToman: null, delivery: { chargeToman: 40, free: false }, totalToman: 1140 },
        payment: { wallet: null, bank: null, discountReservation: null },
        tracking: null,
        cancellationRequest: null,
        canFulfill: true,
        allowedActions: { startProcessing: true, markShipped: false, markDelivered: false, editTracking: false, correctDelivery: true },
      });
      expect(detail.items).toHaveLength(2);
      expect(detail.items[0]).toMatchObject({ perfumeNameEn: "Factory perfume", quantity: expect.any(Number) });
    });

    it("computes allowed actions from the state, the pending request and the permission", async () => {
      const actions = async (state: Parameters<typeof setup>[0], permissions?: PermissionKey[], pending = false) => {
        const s = await setup(state);
        if (pending) await s.f.cancellationRequest({ orderId: s.order.id, status: "pending" });
        const detail = await getAdminOrderDetail(deps(), permissions ? actorOf(s.admin.userId, permissions) : s.admin, s.order.id);
        return detail.allowedActions;
      };
      expect(await actions("processing")).toEqual({ startProcessing: false, markShipped: true, markDelivered: false, editTracking: false, correctDelivery: true });
      expect(await actions("shipped")).toEqual({ startProcessing: false, markShipped: false, markDelivered: true, editTracking: true, correctDelivery: false });
      expect(await actions("delivered")).toEqual({ startProcessing: false, markShipped: false, markDelivered: false, editTracking: true, correctDelivery: false });
      expect(await actions("cancelled")).toEqual({ startProcessing: false, markShipped: false, markDelivered: false, editTracking: false, correctDelivery: false });
      expect(await actions("pending_payment")).toEqual({ startProcessing: false, markShipped: false, markDelivered: false, editTracking: false, correctDelivery: false });
      // A pending request blocks the two fulfilment steps; corrections and tracking stay.
      expect(await actions("paid", undefined, true)).toEqual({ startProcessing: false, markShipped: false, markDelivered: false, editTracking: false, correctDelivery: true });
      // A view-only admin gets no action and canFulfill false.
      const s = await setup("paid");
      const viewer = await getAdminOrderDetail(deps(), actorOf(s.admin.userId, ["view-orders"]), s.order.id);
      expect(viewer.canFulfill).toBe(false);
      expect(viewer.allowedActions).toEqual({ startProcessing: false, markShipped: false, markDelivered: false, editTracking: false, correctDelivery: false });
    });

    it("shows the open cancellation request and the flags", async () => {
      const { f, order, admin } = await setup("paid");
      const requestId = await f.cancellationRequest({ orderId: order.id, status: "pending", reason: "changed_mind" });
      await fx.q("UPDATE orders SET gift_wrap_selected = true, gift_wrap_fee_toman = 30, payable_total_toman = payable_total_toman + 30 WHERE id = $1", [order.id]);
      const detail = await getAdminOrderDetail(deps(), admin, order.id);
      expect(detail.cancellationRequest).toMatchObject({ id: requestId, reason: "changed_mind", note: null });
      expect(detail.flags).toEqual(["cancellation-requested", "gift-wrap"]);
      expect(detail.giftWrap).toEqual({ selected: true, feeToman: 30 });
      expect(detail.summary.giftWrapToman).toBe(30);
    });

    it("describes the payment: wallet debit, bank intent with redirects and attempts, and the discount reservation", async () => {
      const { f, order, admin } = await setup("pending_payment");
      await fx.q("UPDATE orders SET created_at = now() - interval '2 hours' WHERE id = $1", [order.id]);
      const intentId = await f.orderIntent({ orderId: order.id, redirectCount: 2 });
      await f.attempt({ intentId, status: "failed", sequence: 1 });
      const detail = await getAdminOrderDetail(deps(), admin, order.id);
      expect(detail.state).toBe("pending_payment");
      expect(detail.payment.bank).toMatchObject({ amountToman: order.payableTotalToman, redirectsUsed: 2, redirectLimit: 3, deadlinePassed: true });
      expect(detail.payment.bank!.attempts).toHaveLength(1);
      // Reading ran no lazy expiry: the overdue order and its intent are exactly as they were (A5).
      expect(await stateOf(order.id)).toBe("pending_payment");
      expect((await fx.q("SELECT status FROM payment_intents"))[0].status).toBe("open");
    });

    it("builds the timeline newest first from the order's own records, with actors", async () => {
      const { f, order, admin } = await setup("paid");
      await fx.q("INSERT INTO order_state_history (order_id, from_state, to_state, actor_type, reason, created_at) VALUES ($1, 'pending_payment', 'paid', 'system', 'gateway', now() - interval '3 hours')", [order.id]);
      await f.cancellationRequest({ orderId: order.id, status: "rejected", reason: "changed_mind" });
      await correctOrderDelivery(deps(), admin, ctx(admin), order.id, deliveryCorrectionBodySchema.parse(correction()));
      await move(admin, order.id, "processing", "paid");
      await move(admin, order.id, "shipped", "processing", "TRK-9");
      await updateOrderTracking(deps(), admin, ctx(admin), order.id, orderTrackingBodySchema.parse({ trackingCode: "TRK-10" }));
      const detail = await getAdminOrderDetail(deps(), admin, order.id);
      const kinds = detail.timeline.map((entry) => entry.kind);
      expect(kinds).toEqual(expect.arrayContaining(["state_changed", "cancellation_requested", "cancellation_rejected", "delivery_corrected", "tracking_updated"]));
      const times = detail.timeline.map((entry) => Date.parse(entry.at));
      expect(times).toEqual([...times].sort((a, b) => b - a));
      const paid = detail.timeline.find((entry) => entry.kind === "state_changed" && entry.state === "paid");
      expect(paid).toMatchObject({ actor: { kind: "system" }, reason: "gateway" });
      const shipped = detail.timeline.find((entry) => entry.kind === "state_changed" && entry.state === "shipped");
      expect(shipped).toMatchObject({ actor: { kind: "admin" } });
      expect(detail.timeline.find((entry) => entry.kind === "tracking_updated")).toMatchObject({ trackingCode: "TRK-10", actor: { kind: "admin" } });
      expect(detail.timeline.find((entry) => entry.kind === "delivery_corrected")).toMatchObject({ reason: "Shopper called about a typo" });
      expect(detail.timeline.find((entry) => entry.kind === "cancellation_requested")).toMatchObject({ actor: { kind: "shopper" } });
    });

    it("answers 404 for an unknown order and 403 without view-orders", async () => {
      const { order, admin } = await setup("paid");
      await expect(getAdminOrderDetail(deps(), admin, "00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ statusCode: 404 });
      await expect(getAdminOrderDetail(deps(), actorOf(admin.userId, []), order.id)).rejects.toMatchObject({ statusCode: 403 });
    });
  });
});
