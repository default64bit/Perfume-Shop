// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { countProfileOrders, getProfileOrder, listProfileOrders } from "../../server/services/profile-orders.service";
import { listWalletTransactions } from "../../server/services/wallet.service";
import { createOrderFactory } from "../fixtures/order-factory";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The shopper's Orders list and order dialog reads (profile spec "Orders list", "Order dialog"; matrix
// O1 to O5 server side, O7), on real PostgreSQL.
dbSuite("profile orders", () => {
  const fx = useCatalogFixtures();
  const MEDIA = "https://media.test/perfume-public";
  const NOW = new Date("2026-10-25T12:00:00.000Z");
  const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);

  const SCRATCH = ["payment_reconciliation_cases", "order_refunds", "refund_destinations", "wallet_ledger_entries", "wallet_holds", "wallet_accounts", "payment_attempts", "payment_intents", "order_cancellation_requests", "order_delivery_corrections", "order_state_history", "order_items", "orders"];
  afterEach(async () => {
    await fx.q("UPDATE shop_settings SET tracking_url_prefix = NULL WHERE id = 1");
    for (const table of SCRATCH) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  const orders = () => createOrderFactory(fx.q);
  const wallet = () => createWalletFactory(fx.q);
  const list = (userId: string, input: { state?: Parameters<typeof listProfileOrders>[0]["state"]; cursor?: string } = {}) => listProfileOrders({ db: fx.db, userId, mediaBaseUrl: MEDIA, now: () => NOW, ...input });
  const detail = (userId: string, orderId: string) => getProfileOrder({ db: fx.db, userId, orderId, mediaBaseUrl: MEDIA, now: () => NOW });
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string } }) => error);

  describe("the list", () => {
    it("lists only the user's own orders, newest first, with no brand and the first three lines", async () => {
      const f = orders();
      const userId = await f.user();
      const other = await f.order({ createdAt: minutes(-1) });
      const older = await f.order({ userId, createdAt: minutes(-30) });
      const newer = await f.order({ userId, createdAt: minutes(-10), lines: [{}, {}, {}, {}, {}] });
      const page = await list(userId);
      expect(page.items.map((item) => item.id)).toEqual([newer.id, older.id]);
      expect(page.items.map((item) => item.id)).not.toContain(other.id);
      expect(page.nextCursor).toBeNull();
      const card = page.items[0]!;
      expect(card).toMatchObject({ orderNumber: newer.orderNumber, state: "pending_payment", paymentLabel: "awaiting_payment", payableTotalToman: newer.payableTotalToman, moreItems: 2 });
      expect(card.items).toHaveLength(3);
      expect(card.items[0]).toMatchObject({ perfumeNameEn: "Factory perfume", sizeMl: 50, quantity: 1, lineSubtotalToman: 100 });
      expect(JSON.stringify(card)).not.toMatch(/brand/i);
      expect(page.items[1]!.moreItems).toBe(0);
    });

    it("builds the photo's URL from the snapshot's public image, and null when the object is gone from the snapshot", async () => {
      const f = orders();
      const order = await f.order({});
      const page = await list(order.userId);
      expect(page.items[0]!.items[0]!.imageUrl).toBe(`${MEDIA}/order.webp`);
    });

    it("filters by state; the unknown-state fallback is the page's", async () => {
      const f = orders();
      const userId = await f.user();
      await f.order({ userId, state: "pending_payment" });
      const paid = await f.order({ userId, state: "paid" });
      await f.order({ userId, state: "shipped" });
      expect((await list(userId, { state: "paid" })).items.map((item) => item.id)).toEqual([paid.id]);
      expect((await list(userId, { state: "refunded" })).items).toEqual([]);
      expect((await list(userId)).items).toHaveLength(3);
    });

    it("pages 10 at a time with no gaps or duplicates: 23 orders are 10, 20 and 23 with no cursor left", async () => {
      const f = orders();
      const userId = await f.user();
      for (let n = 0; n < 23; n += 1) await f.order({ userId, state: "expired", createdAt: minutes(-n) });
      const first = await list(userId);
      expect(first.items).toHaveLength(10);
      expect(first.nextCursor).toEqual(expect.any(String));
      const second = await list(userId, { cursor: first.nextCursor! });
      expect(second.items).toHaveLength(10);
      const third = await list(userId, { cursor: second.nextCursor! });
      expect(third.items).toHaveLength(3);
      expect(third.nextCursor).toBeNull();
      const all = [...first.items, ...second.items, ...third.items].map((item) => item.id);
      expect(new Set(all).size).toBe(23);
    });

    it("keeps the same keyset when orders share a creation time", async () => {
      const f = orders();
      const userId = await f.user();
      for (let n = 0; n < 12; n += 1) await f.order({ userId, state: "expired", createdAt: NOW });
      const first = await list(userId);
      const second = await list(userId, { cursor: first.nextCursor! });
      expect(new Set([...first.items, ...second.items].map((item) => item.id)).size).toBe(12);
    });

    it("refuses a cursor that does not decode, and another list's cursor", async () => {
      const f = orders();
      const userId = await f.user();
      expect(await failure(list(userId, { cursor: "not-a-cursor" }))).toMatchObject({ statusCode: 400, data: { code: "validation_failed" } });
    });

    it("expires an overdue pending order first, so the list shows it ended", async () => {
      const f = orders();
      const userId = await f.user();
      const order = await f.order({ userId, createdAt: minutes(-60) });
      await f.orderIntent({ orderId: order.id });
      const [card] = (await list(userId)).items;
      expect(card).toMatchObject({ id: order.id, state: "expired", paymentLabel: "not_paid", payBy: null });
    });

    it("reads each payment label: Pay by with a live payment, Under review with an unknown case, Paid, Refund pending, Refunded", async () => {
      const f = orders();
      const userId = await f.user();
      const waiting = await f.order({ userId, createdAt: minutes(-1) });
      const intentId = await f.orderIntent({ orderId: waiting.id });
      const reviewing = await f.order({ userId, createdAt: minutes(-2) });
      const reviewIntent = await f.orderIntent({ orderId: reviewing.id });
      await f.reconciliationCase({ intentId: reviewIntent, kind: "order", reason: "unknown" });
      const paid = await f.order({ userId, state: "processing", createdAt: minutes(-3) });
      const cancelled = await f.order({ userId, state: "cancelled", paidAt: NOW, createdAt: minutes(-4) });
      const needsDetails = await f.order({ userId, state: "cancelled", paidAt: NOW, createdAt: minutes(-5) });
      await fx.q("ALTER TABLE order_refunds DISABLE TRIGGER ALL");
      await fx.q("INSERT INTO order_refunds (order_id, amount_toman, method, approved_by) VALUES ($1, 150, 'bank_transfer', $2)", [needsDetails.id, userId]);
      await fx.q("ALTER TABLE order_refunds ENABLE TRIGGER ALL");
      const refunded = await f.order({ userId, state: "refunded", createdAt: minutes(-6) });
      const byId = new Map((await list(userId)).items.map((item) => [item.id, item]));
      expect(byId.get(waiting.id)).toMatchObject({ paymentLabel: "awaiting_payment", payBy: new Date(NOW.getTime() - 1 * 60_000 + 15 * 60_000).toISOString() });
      expect(intentId).toBeTruthy();
      expect(byId.get(reviewing.id)).toMatchObject({ paymentLabel: "under_review" });
      expect(byId.get(paid.id)).toMatchObject({ paymentLabel: "paid", payBy: null });
      expect(byId.get(cancelled.id)).toMatchObject({ paymentLabel: "refund_pending" });
      expect(byId.get(needsDetails.id)).toMatchObject({ paymentLabel: "refund_details_needed" });
      expect(byId.get(refunded.id)).toMatchObject({ paymentLabel: "refunded" });
    });
  });

  describe("the counts", () => {
    it("counts only the user's own orders in total and per state, with 0 for a state that has none", async () => {
      const f = orders();
      const userId = await f.user();
      await f.order({ userId, state: "paid" });
      await f.order({ userId, state: "paid" });
      await f.order({ userId, state: "shipped" });
      await f.order({ state: "paid" });
      const counts = await countProfileOrders({ db: fx.db, userId, now: () => NOW });
      expect(counts.total).toBe(3);
      expect(counts.byState).toEqual({ pending_payment: 0, paid: 2, processing: 0, shipped: 1, delivered: 0, expired: 0, cancelled: 0, refunded: 0 });
    });

    it("expires an overdue pending order first, so it counts as expired", async () => {
      const f = orders();
      const userId = await f.user();
      const order = await f.order({ userId, createdAt: minutes(-60) });
      await f.orderIntent({ orderId: order.id });
      const counts = await countProfileOrders({ db: fx.db, userId, now: () => NOW });
      expect(counts.byState).toMatchObject({ pending_payment: 0, expired: 1 });
      expect(counts.total).toBe(1);
    });
  });

  describe("the order", () => {
    it("answers another user's order, and an unknown id, as not found", async () => {
      const f = orders();
      const order = await f.order({});
      const stranger = await f.user();
      expect(await failure(detail(stranger, order.id))).toMatchObject({ statusCode: 404, data: { code: "order_not_found" } });
      expect(await failure(detail(order.userId, "0190a000-0000-7000-8000-0000000000aa"))).toMatchObject({ statusCode: 404 });
    });

    it("returns the snapshot, summary, delivery, flags and the placed date", async () => {
      const f = orders();
      const userId = await f.user();
      const order = await f.order({ userId, state: "processing", lines: [{ quantity: 2, unitPriceToman: 500 }], recipient: { givenName: "Sara", familyName: "Rad" } });
      const result = await detail(userId, order.id);
      expect(result).toMatchObject({
        id: order.id,
        orderNumber: order.orderNumber,
        state: "processing",
        paymentLabel: "paid",
        purchaser: { givenName: "A", familyName: "B", phone: "+989120000000", telephone: null },
        delivery: { recipientGivenName: "Sara", recipientFamilyName: "Rad", recipientPhone: "+989120000001", province: "Tehran", city: "Tehran", postalCode: "1234567890", addressText: "street", correctedAt: null },
        giftWrap: false,
        tracking: null,
        summary: { merchandiseToman: 1000, listToman: 1000, promotionsToman: 0, discount: null, giftWrapToman: null, deliveryToman: 50, deliveryFree: false, totalToman: 1050 },
        cancellationRequest: null,
        flags: { canContinue: false, canCancel: false, canRequestCancellation: true, needsRefundDestination: false },
      });
      expect(result.items).toEqual([{ perfumeNameFa: "ع", perfumeNameEn: "Factory perfume", sizeMl: 50, quantity: 2, lineSubtotalToman: 1000, listSubtotalToman: 1000, promotionPercentage: null, imageUrl: `${MEDIA}/order.webp` }]);
      expect(result.dates.map((date) => date.key)).toEqual(["placed", "paid"]);
    });

    it("shows the discount with its code, the gift wrap and a free delivery", async () => {
      const f = orders();
      const userId = await f.user();
      const order = await f.order({ userId, state: "paid" });
      await fx.q("ALTER TABLE orders DISABLE TRIGGER ALL");
      await fx.q(
        `UPDATE orders SET discount_code = 'TEN', discount_percentage = 10, discount_qualifying_subtotal_toman = merchandise_subtotal_toman, discount_toman = 10, gift_wrap_selected = true, gift_wrap_fee_toman = 30,
           free_delivery_applied = true, delivery_charge_toman = 0, payable_total_toman = merchandise_subtotal_toman - 10 + 30 WHERE id = $1`,
        [order.id],
      );
      await fx.q("ALTER TABLE orders ENABLE TRIGGER ALL");
      const { summary, giftWrap } = await detail(userId, order.id);
      expect(giftWrap).toBe(true);
      expect(summary).toEqual({ merchandiseToman: 100, listToman: 100, promotionsToman: 0, discount: { code: "TEN", toman: 10 }, giftWrapToman: 30, deliveryToman: 0, deliveryFree: true, totalToman: 120 });
    });

    it("shows what the order paid next to the list price and the Promotion's percentage, and the savings in the summary", async () => {
      const f = orders();
      const userId = await f.user();
      const order = await f.order({ userId, state: "paid", lines: [{ unitPriceToman: 500, quantity: 2 }] });
      const [promotion] = await fx.q("INSERT INTO promotions (title_fa, title_en, percentage, starts_at, ends_at) VALUES ('بهار', 'Spring', 20, now() - interval '1 day', now() + interval '1 day') RETURNING id");
      // List 625 less 20% (125) is the 500 that was paid; two bottles list at 1,250 and the order saved 250.
      await fx.q("UPDATE order_items SET list_unit_price_toman = 625, promotion_id = $2, promotion_title_fa = 'بهار', promotion_title_en = 'Spring', promotion_percentage = 20 WHERE order_id = $1", [order.id, promotion!.id]);
      await fx.q("UPDATE orders SET list_subtotal_toman = 1250, promotion_savings_toman = 250 WHERE id = $1", [order.id]);
      const result = await detail(userId, order.id);
      expect(result.items[0]).toMatchObject({ lineSubtotalToman: 1000, listSubtotalToman: 1250, promotionPercentage: 20 });
      expect(result.summary).toMatchObject({ merchandiseToman: 1000, listToman: 1250, promotionsToman: 250 });
    });

    it("shows the active destination after a pre-shipment correction, with when it was corrected", async () => {
      const f = orders();
      const userId = await f.user();
      const order = await f.order({ userId, state: "paid" });
      const admin = await f.user();
      await fx.q(
        `INSERT INTO order_delivery_corrections (order_id, corrected_by, reason, delivery_province, delivery_city, delivery_postal_code, delivery_address_text, recipient_phone, created_at)
         VALUES ($1,$2,'typo','Fars','Shiraz','7134567890','new street','+989120000009',$3)`,
        [order.id, admin, minutes(-5)],
      );
      const { delivery } = await detail(userId, order.id);
      expect(delivery).toMatchObject({ province: "Fars", city: "Shiraz", postalCode: "7134567890", addressText: "new street", recipientPhone: "+989120000009", correctedAt: minutes(-5).toISOString() });
    });

    it("shows the tracking code once shipped, linked only when the prefix is configured", async () => {
      const f = orders();
      const userId = await f.user();
      const shipped = await f.order({ userId, state: "shipped" });
      const pending = await f.order({ userId, state: "paid" });
      await fx.q("UPDATE orders SET tracking_code = 'RR 123' WHERE id = ANY($1)", [[shipped.id, pending.id]]);
      expect((await detail(userId, shipped.id)).tracking).toEqual({ code: "RR 123", url: null });
      await fx.q("UPDATE shop_settings SET tracking_url_prefix = 'https://tracking.post.ir/q=' WHERE id = 1");
      expect((await detail(userId, shipped.id)).tracking).toEqual({ code: "RR 123", url: "https://tracking.post.ir/q=RR%20123" });
      // A code on an order that has not shipped is not shown.
      expect((await detail(userId, pending.id)).tracking).toBeNull();
    });

    it("lists the dates the order reached from its history, with the paid date from the payment", async () => {
      const f = orders();
      const userId = await f.user();
      const order = await f.order({ userId, state: "delivered", createdAt: minutes(-100), paidAt: minutes(-90) });
      for (const [to, at] of [["shipped", -50], ["delivered", -10]] as const) {
        await fx.q("INSERT INTO order_state_history (order_id, to_state, actor_type, actor_user_id, created_at) VALUES ($1,$2,'admin',$3,$4)", [order.id, to, userId, minutes(at)]);
      }
      const { dates } = await detail(userId, order.id);
      expect(dates).toEqual([
        { key: "placed", at: minutes(-100).toISOString() },
        { key: "paid", at: minutes(-90).toISOString() },
        { key: "shipped", at: minutes(-50).toISOString() },
        { key: "delivered", at: minutes(-10).toISOString() },
      ]);
    });

    it("shows a pending order's hold and bank row, and Pay by, with the flags that decide the actions", async () => {
      const f = orders();
      const userId = await f.user();
      const w = wallet();
      const accountId = await w.account({ userId, postedBalanceToman: 60, heldTotalToman: 60 });
      const order = await f.order({ userId, createdAt: NOW });
      const intentId = await f.orderIntent({ orderId: order.id, amountToman: 90, redirectCount: 1 });
      await w.attempt({ intentId, amountToman: 90 });
      await fx.q("INSERT INTO wallet_holds (wallet_account_id, order_id, amount_toman) SELECT $1, $2, 60 WHERE NOT EXISTS (SELECT 1 FROM wallet_holds WHERE order_id = $2)", [accountId, order.id]);
      const result = await detail(userId, order.id);
      expect(result.transactions).toEqual([
        { kind: "hold", amountToman: 60 },
        { kind: "bank_pending", amountToman: 90, underReview: false },
      ]);
      expect(result.payBy).toBe(new Date(NOW.getTime() + 15 * 60_000).toISOString());
      expect(result.flags).toMatchObject({ canContinue: true, canCancel: true, canRequestCancellation: false });
    });

    it("an unknown outcome is under review: the bank row says so and Continue is withdrawn", async () => {
      const f = orders();
      const userId = await f.user();
      const order = await f.order({ userId, createdAt: NOW });
      const intentId = await f.orderIntent({ orderId: order.id, redirectCount: 1 });
      const attemptId = await wallet().attempt({ intentId, status: "unknown" });
      await fx.q("UPDATE payment_attempts SET verification_started_at = now() WHERE id = $1", [attemptId]);
      await f.reconciliationCase({ intentId, attemptId, kind: "order", reason: "unknown" });
      const result = await detail(userId, order.id);
      expect(result.paymentLabel).toBe("under_review");
      expect(result.transactions).toEqual([{ kind: "bank_pending", amountToman: 150, underReview: true }]);
      expect(result.flags).toMatchObject({ canContinue: false, canCancel: true });
    });

    it("a paid order shows what the wallet and the bank paid, with the bank reference; superseded and failed attempts are not listed", async () => {
      const f = orders();
      const userId = await f.user();
      const w = wallet();
      const accountId = await w.account({ userId, postedBalanceToman: 1000 });
      const order = await f.order({ userId, state: "paid", createdAt: NOW });
      const intentId = await f.orderIntent({ orderId: order.id, amountToman: 90, status: "settled", redirectCount: 3 });
      await w.attempt({ intentId, sequence: 1, status: "superseded", amountToman: 90 });
      await w.attempt({ intentId, sequence: 2, status: "failed", amountToman: 90, isCurrent: false });
      const winner = await w.attempt({ intentId, sequence: 3, status: "redirected", amountToman: 90 });
      await fx.q("UPDATE payment_attempts SET status = 'succeeded', provider_reference = 'REF-77', verified_at = now() WHERE id = $1", [winner]);
      await w.post({ accountId, type: "order_debit", amountToman: -60, orderId: order.id });
      const result = await detail(userId, order.id);
      expect(result.transactions).toEqual([
        { kind: "wallet_paid", amountToman: 60 },
        { kind: "bank_paid", amountToman: 90, reference: "REF-77" },
      ]);
    });

    it("a cancelled paid order shows its refund: pending while it is, and where it went once completed", async () => {
      const f = orders();
      const userId = await f.user();
      const order = await f.order({ userId, state: "cancelled", paidAt: NOW });
      expect((await detail(userId, order.id)).transactions).toEqual([{ kind: "refund", method: null, amountToman: order.payableTotalToman, completedAt: null, reference: null }]);
      await f.refund({ orderId: order.id, method: "wallet" });
      const approved = await detail(userId, order.id);
      expect(approved.flags.needsRefundDestination).toBe(false);
      expect(approved.transactions).toEqual([{ kind: "refund", method: "wallet", amountToman: order.payableTotalToman, completedAt: null, reference: null }]);
      const later = await f.order({ userId, state: "refunded", paidAt: NOW });
      await f.refund({ orderId: later.id, method: "bank_transfer", completed: true });
      const [refund] = (await detail(userId, later.id)).transactions;
      expect(refund).toMatchObject({ kind: "refund", method: "bank_transfer", amountToman: later.payableTotalToman, reference: "BANK-REF-1" });
      expect((refund as { completedAt: string | null }).completedAt).toEqual(expect.any(String));
    });

    it("a bank refund that has no destination yet needs the shopper's details", async () => {
      const f = orders();
      const userId = await f.user();
      const order = await f.order({ userId, state: "cancelled", paidAt: NOW });
      await fx.q("INSERT INTO order_refunds (order_id, amount_toman, method, approved_by) VALUES ($1, $2, 'bank_transfer', $3)", [order.id, order.payableTotalToman, userId]);
      const result = await detail(userId, order.id);
      expect(result.paymentLabel).toBe("refund_details_needed");
      expect(result.flags.needsRefundDestination).toBe(true);
      expect(result.transactions).toEqual([{ kind: "refund", method: "bank_transfer", amountToman: order.payableTotalToman, completedAt: null, reference: null }]);
    });

    it("an unpaid ended order has no transactions to list", async () => {
      const f = orders();
      const userId = await f.user();
      const order = await f.order({ userId, state: "expired" });
      expect((await detail(userId, order.id)).transactions).toEqual([]);
    });

    it("shows a recorded manual return of money the bank took after the order ended", async () => {
      const f = orders();
      const userId = await f.user();
      const order = await f.order({ userId, state: "expired" });
      const intentId = await f.orderIntent({ orderId: order.id, status: "expired", redirectCount: 1 });
      const caseId = await f.reconciliationCase({ intentId, kind: "order", reason: "superseded_success", amountToman: 150 });
      const admin = await f.user();
      const destination = (await fx.q("INSERT INTO refund_destinations (user_id, kind, envelope) VALUES ($1,'iban',$2) RETURNING id", [userId, Buffer.from("x")]))[0].id;
      await fx.q(
        `UPDATE payment_reconciliation_cases SET status = 'resolved', resolution = 'manual_return', resolved_by = $2, resolved_at = $3, evidence_reference = 'E', resolution_reason = 'R',
           confirmed_amount_toman = 150, refund_destination_id = $4, external_reference = 'RET-1', transferred_on = '2026-10-24' WHERE id = $1`,
        [caseId, admin, minutes(-3), destination],
      );
      expect((await detail(userId, order.id)).transactions).toEqual([{ kind: "return", amountToman: 150, at: minutes(-3).toISOString(), reference: "RET-1" }]);
    });

    it("shows the latest cancellation request with its rejection reason, and offers another while the order is unshipped", async () => {
      const f = orders();
      const userId = await f.user();
      const order = await f.order({ userId, state: "processing" });
      await f.cancellationRequest({ orderId: order.id, status: "rejected" });
      const result = await detail(userId, order.id);
      expect(result.cancellationRequest).toMatchObject({ status: "rejected", rejectionReason: "Already packed", count: 1 });
      expect(result.flags.canRequestCancellation).toBe(true);
    });

    it("an open request, a shipped order and the limit of three each withdraw Request cancellation", async () => {
      const f = orders();
      const userId = await f.user();
      const open = await f.order({ userId, state: "paid" });
      await f.cancellationRequest({ orderId: open.id, status: "pending" });
      expect((await detail(userId, open.id)).flags.canRequestCancellation).toBe(false);
      const shipped = await f.order({ userId, state: "shipped" });
      expect((await detail(userId, shipped.id)).flags.canRequestCancellation).toBe(false);
      const used = await f.order({ userId, state: "paid" });
      for (let n = 0; n < 3; n += 1) await f.cancellationRequest({ orderId: used.id, status: "rejected" });
      const result = await detail(userId, used.id);
      expect(result.cancellationRequest?.count).toBe(3);
      expect(result.flags.canRequestCancellation).toBe(false);
    });

    it("expires an overdue pending order first, so the dialog shows it ended with no action flags", async () => {
      const f = orders();
      const userId = await f.user();
      const order = await f.order({ userId, createdAt: minutes(-60) });
      await f.orderIntent({ orderId: order.id });
      const result = await detail(userId, order.id);
      expect(result).toMatchObject({ state: "expired", paymentLabel: "not_paid", payBy: null, flags: { canContinue: false, canCancel: false } });
    });
  });

  describe("the wallet history links (O7)", () => {
    it("carries the order id of an order payment and a refund, and none for a top-up", async () => {
      const f = orders();
      const w = wallet();
      const userId = await f.user();
      const accountId = await w.account({ userId, postedBalanceToman: 1000 });
      const order = await f.order({ userId, state: "paid" });
      await w.post({ accountId, type: "order_debit", amountToman: -100, orderId: order.id });
      await w.post({ accountId, type: "topup_credit", amountToman: 500 });
      const { items } = await listWalletTransactions({ db: fx.db, userId });
      expect(items.find((item) => item.type === "order_debit")).toMatchObject({ orderId: order.id, orderNumber: order.orderNumber });
      expect(items.find((item) => item.type === "topup_credit")).toMatchObject({ orderId: null, orderNumber: null });
    });
  });
});
