// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { ADMIN_PAGE_SIZE } from "../../shared/schemas/admin-list";
import { adminOrderListQuerySchema, type AdminOrderListQuery } from "../../shared/schemas/admin-orders";
import { listAdminOrders } from "../../server/services/admin-orders.service";
import { getNavCounts } from "../../server/services/admin-nav-counts.service";
import { createOrderFactory } from "../fixtures/order-factory";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The admin Orders list read (admin-orders spec "Orders list", "Status badges"; matrix A1 to A5), on real PostgreSQL.
dbSuite("admin orders list", () => {
  const fx = useCatalogFixtures();
  const NOW = new Date("2026-10-25T12:00:00.000Z");
  const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);

  const SCRATCH = ["payment_reconciliation_cases", "order_refunds", "refund_destinations", "wallet_ledger_entries", "wallet_holds", "wallet_accounts", "payment_attempts", "payment_intents", "order_cancellation_requests", "order_delivery_corrections", "order_state_history", "order_items", "orders"];
  afterEach(async () => {
    for (const table of SCRATCH) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  const orders = () => createOrderFactory(fx.q);
  const query = (input: Record<string, unknown> = {}): AdminOrderListQuery => adminOrderListQuerySchema.parse(input);
  const list = (input: Record<string, unknown> = {}) => listAdminOrders({ db: fx.db }, query(input));
  const ids = async (input: Record<string, unknown> = {}) => (await list(input)).items.map((item) => item.id);

  describe("the tabs (A1)", () => {
    it("Needs action is the paid orders plus the cancelled orders that were paid, oldest first, and the count equals the badge", async () => {
      const f = orders();
      const newest = await f.order({ state: "paid", createdAt: minutes(-10) });
      const oldest = await f.order({ state: "paid", createdAt: minutes(-90) });
      const refundPending = await f.order({ state: "cancelled", paidAt: minutes(-70), createdAt: minutes(-80) });
      await f.order({ state: "cancelled", createdAt: minutes(-85) }); // cancelled unpaid
      await f.order({ state: "processing", createdAt: minutes(-95) });
      await f.order({ state: "pending_payment", createdAt: minutes(-96) });
      await f.order({ state: "refunded", createdAt: minutes(-97) });
      const result = await list();
      expect(result.items.map((item) => item.id)).toEqual([oldest.id, refundPending.id, newest.id]);
      expect(result.total).toBe(3);
      expect(result.needsActionCount).toBe(3);
      const admin = { userId: crypto.randomUUID(), permissions: [], has: () => true } as never;
      expect((await getNavCounts({ db: fx.db }, admin)).ordersNeedingAction).toBe(3);
    });

    it("breaks ties between orders placed at the same moment by id, ascending", async () => {
      const f = orders();
      const a = await f.order({ state: "paid", createdAt: NOW });
      const b = await f.order({ state: "paid", createdAt: NOW });
      expect(await ids()).toEqual([a.id, b.id].sort());
    });

    it("All is every order, newest first, and the State select narrows it", async () => {
      const f = orders();
      const old = await f.order({ state: "shipped", createdAt: minutes(-30) });
      const mid = await f.order({ state: "paid", createdAt: minutes(-20) });
      const recent = await f.order({ state: "expired", createdAt: minutes(-10) });
      expect(await ids({ tab: "all" })).toEqual([recent.id, mid.id, old.id]);
      expect(await ids({ tab: "all", state: "shipped" })).toEqual([old.id]);
      expect(await ids({ tab: "all", state: "refunded" })).toEqual([]);
    });

    it("All can be listed oldest first (the Dashboard's oldest paid order link), with the State select still narrowing it", async () => {
      const f = orders();
      const old = await f.order({ state: "paid", createdAt: minutes(-30) });
      const mid = await f.order({ state: "shipped", createdAt: minutes(-20) });
      const recent = await f.order({ state: "paid", createdAt: minutes(-10) });
      expect(await ids({ tab: "all", sort: "oldest" })).toEqual([old.id, mid.id, recent.id]);
      expect(await ids({ tab: "all", state: "paid", sort: "oldest" })).toEqual([old.id, recent.id]);
    });

    it("the State select means nothing on the Needs action tab", async () => {
      const f = orders();
      const paid = await f.order({ state: "paid" });
      await f.order({ state: "shipped" });
      expect(await ids({ tab: "needs-action", state: "shipped" })).toEqual([paid.id]);
    });

    it("the count ignores the search and the filters, and a refunded order leaves the queue", async () => {
      const f = orders();
      await f.order({ state: "paid" });
      const cancelled = await f.order({ state: "cancelled", paidAt: NOW });
      expect((await list({ q: "nobody-by-this-name" })).needsActionCount).toBe(2);
      await fx.q("ALTER TABLE orders DISABLE TRIGGER ALL");
      await fx.q("UPDATE orders SET state = 'refunded' WHERE id = $1", [cancelled.id]);
      await fx.q("ALTER TABLE orders ENABLE TRIGGER ALL");
      expect((await list()).needsActionCount).toBe(1);
    });

    it("an overdue pending order stays pending: reads run no lazy expiry (A5)", async () => {
      const f = orders();
      const order = await f.order({ createdAt: minutes(-120) });
      await f.orderIntent({ orderId: order.id });
      const [row] = (await list({ tab: "all" })).items;
      expect(row).toMatchObject({ id: order.id, state: "pending_payment" });
      expect((await fx.q("SELECT state FROM orders WHERE id = $1", [order.id]))[0].state).toBe("pending_payment");
      expect((await fx.q("SELECT status FROM payment_intents"))[0].status).toBe("open");
    });
  });

  describe("the rows", () => {
    it("carry the purchaser snapshot, the item count, the payable total and the state", async () => {
      const f = orders();
      const userId = await f.user();
      const order = await f.order({ userId, state: "paid", lines: [{ quantity: 2, unitPriceToman: 500 }, { quantity: 3, unitPriceToman: 100 }] });
      const [row] = (await list()).items;
      expect(row).toEqual({
        id: order.id,
        orderNumber: order.orderNumber,
        createdAt: expect.any(String),
        purchaserName: "A B",
        purchaserPhone: "+989120000000",
        purchaserDisabled: false,
        itemCount: 5,
        payableTotalToman: 1350,
        paymentSources: [],
        state: "paid",
        flags: [],
      });
    });

    it("uses the snapshot, not the account, and shows Disabled for a disabled account", async () => {
      const f = orders();
      const userId = await f.user();
      await f.order({ userId, state: "paid" });
      await fx.q("UPDATE users SET given_name = 'Changed', status = 'disabled' WHERE id = $1", [userId]);
      const [row] = (await list()).items;
      expect(row).toMatchObject({ purchaserName: "A B", purchaserDisabled: true });
    });

    it("show how an order was paid: wallet, bank, or both; none while unpaid", async () => {
      const f = orders();
      const w = createWalletFactory(fx.q);
      const userId = await f.user();
      const accountId = await w.account({ userId, postedBalanceToman: 10_000 });
      const walletOnly = await f.order({ userId, state: "paid", createdAt: minutes(-3) });
      await w.post({ accountId, type: "order_debit", amountToman: -100, orderId: walletOnly.id });
      const bankOnly = await f.order({ userId, state: "paid", createdAt: minutes(-2) });
      const bankIntent = await f.orderIntent({ orderId: bankOnly.id, status: "settled" });
      const bankAttempt = await w.attempt({ intentId: bankIntent });
      await fx.q("UPDATE payment_attempts SET status = 'succeeded', provider_reference = 'R1', verified_at = now() WHERE id = $1", [bankAttempt]);
      const both = await f.order({ userId, state: "processing", createdAt: minutes(-1) });
      await w.post({ accountId, type: "order_debit", amountToman: -50, orderId: both.id });
      const bothIntent = await f.orderIntent({ orderId: both.id, status: "settled" });
      const bothAttempt = await w.attempt({ intentId: bothIntent });
      await fx.q("UPDATE payment_attempts SET status = 'succeeded', provider_reference = 'R2', verified_at = now() WHERE id = $1", [bothAttempt]);
      const unpaid = await f.order({ userId, state: "pending_payment", createdAt: minutes(0) });
      const byId = new Map((await list({ tab: "all" })).items.map((item) => [item.id, item.paymentSources]));
      expect(byId.get(walletOnly.id)).toEqual(["wallet"]);
      expect(byId.get(bankOnly.id)).toEqual(["bank"]);
      expect(byId.get(both.id)).toEqual(["wallet", "bank"]);
      expect(byId.get(unpaid.id)).toEqual([]);
    });

    it("carry every flag they have, in the column's order", async () => {
      const f = orders();
      const w = createWalletFactory(fx.q);
      const order = await f.order({ state: "paid" });
      await f.cancellationRequest({ orderId: order.id, status: "pending" });
      const intent = await f.orderIntent({ orderId: order.id, status: "settled" });
      await f.reconciliationCase({ intentId: intent, kind: "order", reason: "superseded_success" });
      const admin = await f.user();
      await fx.q("INSERT INTO order_delivery_corrections (order_id, corrected_by, reason, delivery_province, delivery_city, delivery_postal_code, delivery_address_text, recipient_phone) VALUES ($1,$2,'typo','tehran','C','1234567890','a','+989120000009')", [order.id, admin]);
      await fx.q("UPDATE orders SET gift_wrap_selected = true, gift_wrap_fee_toman = 30, payable_total_toman = payable_total_toman + 30 WHERE id = $1", [order.id]);
      void w;
      const [row] = (await list()).items;
      expect(row!.flags).toEqual(["cancellation-requested", "payment-under-review", "delivery-corrected", "gift-wrap"]);
    });

    it("flag a cancelled paid order Refund pending, and Refund details needed for a bank refund with no destination", async () => {
      const f = orders();
      const pending = await f.order({ state: "cancelled", paidAt: NOW, createdAt: minutes(-2) });
      const needsDetails = await f.order({ state: "cancelled", paidAt: NOW, createdAt: minutes(-1) });
      await fx.q("INSERT INTO order_refunds (order_id, amount_toman, method, approved_by) VALUES ($1, $2, 'bank_transfer', $3)", [needsDetails.id, needsDetails.payableTotalToman, needsDetails.userId]);
      const byId = new Map((await list()).items.map((item) => [item.id, item.flags]));
      expect(byId.get(pending.id)).toEqual(["refund-pending"]);
      expect(byId.get(needsDetails.id)).toEqual(["refund-pending", "refund-details-needed"]);
    });

    it("a resolved reconciliation case is not an under-review flag", async () => {
      const f = orders();
      const order = await f.order({ state: "paid" });
      const intent = await f.orderIntent({ orderId: order.id, status: "settled" });
      const caseId = await f.reconciliationCase({ intentId: intent, kind: "order", reason: "no_callback" });
      await fx.q("UPDATE payment_reconciliation_cases SET status = 'resolved', resolution = 'no_funds_received', resolved_by = $2, resolved_at = now(), evidence_reference = 'E', resolution_reason = 'R' WHERE id = $1", [caseId, order.userId]);
      expect((await list()).items[0]!.flags).toEqual([]);
    });
  });

  describe("search (A2)", () => {
    it("an Iranian mobile is an exact match on the purchaser or the recipient phone, in any digits", async () => {
      const f = orders();
      const bought = await f.order({ state: "paid" });
      const received = await f.order({ state: "paid" });
      const other = await f.order({ state: "paid" });
      await fx.q("UPDATE orders SET purchaser_phone_snapshot = '+989121234567' WHERE id = $1", [bought.id]);
      await fx.q("UPDATE orders SET recipient_phone = '+989121234567' WHERE id = $1", [received.id]);
      for (const q of ["09121234567", "۰۹۱۲۱۲۳۴۵۶۷", "+98 912 123 4567", "9121234567"]) {
        expect((await ids({ q })).sort(), q).toEqual([bought.id, received.id].sort());
      }
      expect(await ids({ q: "09129999999" })).toEqual([]);
      void other;
    });

    it("all-digit text is an exact order number, in any digits", async () => {
      const f = orders();
      const a = await f.order({ state: "paid" });
      await f.order({ state: "paid" });
      for (const q of [String(a.orderNumber), String(a.orderNumber).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!)]) expect(await ids({ q }), q).toEqual([a.id]);
      expect(await ids({ q: String(a.orderNumber).slice(0, -1) })).toEqual([]);
      expect(await ids({ q: "9".repeat(18) })).toEqual([]);
    });

    it("anything else is a normalized contains-match on the purchaser and recipient names", async () => {
      const f = orders();
      const bySnapshot = await f.order({ state: "paid" });
      const byRecipient = await f.order({ state: "paid", recipient: { givenName: "Mina", familyName: "Karimi" } });
      const none = await f.order({ state: "paid" });
      await fx.q("UPDATE orders SET purchaser_given_name = 'علی', purchaser_family_name = 'رضایی' WHERE id = $1", [bySnapshot.id]);
      // Arabic Yeh and Kaf in the stored name, Persian in the query (and the other way round).
      await fx.q("UPDATE orders SET recipient_family_name = 'كريمي' WHERE id = $1", [byRecipient.id]);
      expect(await ids({ q: "رضایی" })).toEqual([bySnapshot.id]);
      expect(await ids({ q: "رضايي" })).toEqual([bySnapshot.id]);
      expect(await ids({ q: "علی رضا" })).toEqual([bySnapshot.id]);
      expect(await ids({ q: "کریمی" })).toEqual([byRecipient.id]);
      expect(await ids({ q: "MINA" })).toEqual([byRecipient.id]);
      expect(await ids({ q: "zzz" })).toEqual([]);
      void none;
    });

    it("treats % and _ in the text literally", async () => {
      const f = orders();
      const order = await f.order({ state: "paid" });
      await fx.q("UPDATE orders SET purchaser_given_name = '50%' WHERE id = $1", [order.id]);
      await f.order({ state: "paid" });
      expect(await ids({ q: "50%" })).toEqual([order.id]);
      expect(await ids({ q: "%" })).toEqual([order.id]);
    });

    it("applies on both tabs", async () => {
      const f = orders();
      const paid = await f.order({ state: "paid" });
      const shipped = await f.order({ state: "shipped" });
      await fx.q("UPDATE orders SET purchaser_given_name = 'Zed' WHERE id = ANY($1)", [[paid.id, shipped.id]]);
      expect(await ids({ q: "zed" })).toEqual([paid.id]);
      expect((await ids({ tab: "all", q: "zed" })).sort()).toEqual([paid.id, shipped.id].sort());
    });
  });

  describe("filters (A3)", () => {
    it("Placed between is inclusive Tehran days: 00:00 Tehran starts a day and the next 00:00 ends it", async () => {
      const f = orders();
      // Tehran is UTC+3:30 in October 2026 (no DST since 2023).
      const justBefore = await f.order({ state: "paid", createdAt: new Date("2026-10-24T20:29:59.000Z") }); // 23:59:59 on the 24th
      const dayStart = await f.order({ state: "paid", createdAt: new Date("2026-10-24T20:30:00.000Z") }); // 00:00 on the 25th
      const dayEnd = await f.order({ state: "paid", createdAt: new Date("2026-10-25T20:29:59.000Z") }); // 23:59:59 on the 25th
      const nextDay = await f.order({ state: "paid", createdAt: new Date("2026-10-25T20:30:00.000Z") }); // 00:00 on the 26th
      expect((await ids({ from: "2026-10-25", to: "2026-10-25" })).sort()).toEqual([dayStart.id, dayEnd.id].sort());
      expect((await ids({ from: "2026-10-25" })).sort()).toEqual([dayStart.id, dayEnd.id, nextDay.id].sort());
      expect((await ids({ to: "2026-10-24" })).sort()).toEqual([justBefore.id]);
      expect(await ids({ from: "2026-10-26", to: "2026-10-25" })).toEqual([]);
    });

    it("each Flag narrows to the orders that carry it; Refund pending covers both refund flags", async () => {
      const f = orders();
      const plain = await f.order({ state: "paid", createdAt: minutes(-9) });
      const requested = await f.order({ state: "paid", createdAt: minutes(-8) });
      await f.cancellationRequest({ orderId: requested.id, status: "pending" });
      await f.cancellationRequest({ orderId: plain.id, status: "rejected" });
      const reviewing = await f.order({ state: "paid", createdAt: minutes(-7) });
      const intent = await f.orderIntent({ orderId: reviewing.id, status: "settled" });
      await f.reconciliationCase({ intentId: intent, kind: "order", reason: "unknown" });
      const refundPending = await f.order({ state: "cancelled", paidAt: NOW, createdAt: minutes(-6) });
      const needsDetails = await f.order({ state: "cancelled", paidAt: NOW, createdAt: minutes(-5) });
      await fx.q("INSERT INTO order_refunds (order_id, amount_toman, method, approved_by) VALUES ($1, $2, 'bank_transfer', $3)", [needsDetails.id, needsDetails.payableTotalToman, needsDetails.userId]);
      const corrected = await f.order({ state: "processing", createdAt: minutes(-4) });
      await fx.q("INSERT INTO order_delivery_corrections (order_id, corrected_by, reason, delivery_province, delivery_city, delivery_postal_code, delivery_address_text, recipient_phone) VALUES ($1,$2,'typo','tehran','C','1234567890','a','+989120000009')", [corrected.id, plain.userId]);
      const wrapped = await f.order({ state: "paid", createdAt: minutes(-3) });
      await fx.q("UPDATE orders SET gift_wrap_selected = true, gift_wrap_fee_toman = 30, payable_total_toman = payable_total_toman + 30 WHERE id = $1", [wrapped.id]);
      const all = { tab: "all" };
      expect(await ids({ ...all, flag: "cancellation-requested" })).toEqual([requested.id]);
      expect(await ids({ ...all, flag: "payment-under-review" })).toEqual([reviewing.id]);
      expect((await ids({ ...all, flag: "refund-pending" })).sort()).toEqual([refundPending.id, needsDetails.id].sort());
      expect(await ids({ ...all, flag: "delivery-corrected" })).toEqual([corrected.id]);
      expect(await ids({ ...all, flag: "gift-wrap" })).toEqual([wrapped.id]);
    });

    it("the filters combine with the tab, the search and each other", async () => {
      const f = orders();
      const a = await f.order({ state: "paid", createdAt: new Date("2026-10-25T10:00:00Z") });
      const b = await f.order({ state: "paid", createdAt: new Date("2026-10-20T10:00:00Z") });
      await fx.q("UPDATE orders SET gift_wrap_selected = true, gift_wrap_fee_toman = 30, payable_total_toman = payable_total_toman + 30 WHERE id = ANY($1)", [[a.id, b.id]]);
      expect(await ids({ flag: "gift-wrap", from: "2026-10-24" })).toEqual([a.id]);
      expect(await ids({ flag: "gift-wrap", q: String(b.orderNumber) })).toEqual([b.id]);
    });
  });

  describe("paging", () => {
    it("serves 20 a page with the total, and a page past the end is empty", async () => {
      const f = orders();
      for (let n = 0; n < 23; n += 1) await f.order({ state: "paid", createdAt: minutes(-n) });
      const first = await list();
      expect(first).toMatchObject({ total: 23, page: 1, pageSize: ADMIN_PAGE_SIZE });
      expect(first.items).toHaveLength(20);
      const second = await list({ page: 2 });
      expect(second.items).toHaveLength(3);
      expect(new Set([...first.items, ...second.items].map((item) => item.id)).size).toBe(23);
      expect((await list({ page: 5 })).items).toEqual([]);
    });
  });

  describe("the query", () => {
    it("refuses an unknown tab, state or flag, a bad day and a bad page", () => {
      for (const bad of [{ tab: "x" }, { state: "x" }, { flag: "x" }, { from: "2026-13-01" }, { to: "tomorrow" }, { page: "0" }]) expect(adminOrderListQuerySchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    });
  });
});
