// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { getDashboard, getNeedsAttention } from "../../server/services/admin-dashboard.service";
import { getNavCounts } from "../../server/services/admin-nav-counts.service";
import type { AdminActor } from "../../server/services/authorization";
import { NEEDS_ATTENTION_ROW_KEYS } from "../../shared/constants/dashboard-modules";
import { createOrderFactory } from "../fixtures/order-factory";
import { createReviewFactory } from "../fixtures/review-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The Dashboard's reads (admin-dashboard spec "Needs attention", "Dashboard layout storage"), on real PostgreSQL:
// each Needs attention row is counted by the menu badge's own function, so the two always match.
dbSuite("admin dashboard", () => {
  const fx = useCatalogFixtures();
  const NOW = new Date("2026-10-25T12:00:00.000Z");
  const hoursAgo = (n: number) => new Date(NOW.getTime() - n * 3_600_000);
  const SCRATCH = [
    "admin_dashboard_preferences", "payment_reconciliation_cases", "order_refunds", "refund_destinations", "wallet_ledger_entries", "wallet_holds", "wallet_accounts", "payment_attempts",
    "payment_intents", "order_cancellation_requests", "order_delivery_corrections", "order_state_history", "order_items", "orders", "contact_messages",
  ];
  afterEach(async () => {
    for (const table of SCRATCH) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  const actor = (...permissions: string[]): AdminActor => ({ userId: crypto.randomUUID(), permissions, isSuper: false, has: (key) => permissions.includes(key) });
  const orders = () => createOrderFactory((sql, params) => fx.q(sql, params));
  const attention = (who: AdminActor) => getNeedsAttention({ db: fx.db }, who);
  const rowOf = async (who: AdminActor, key: string) => (await attention(who)).rows.find((row) => row.key === key);
  const message = (createdAt: Date, extra: { purged?: boolean } = {}) =>
    fx.q(
      `INSERT INTO contact_messages (given_name, family_name, phone_e164, body, locale, ip_hash, token_id, status, personal_purged_at, created_at)
       VALUES ('Mina', 'Rad', '+989120001000', 'Hello', 'fa', 'ip', $1, 'new', $2, $3)`,
      [crypto.randomUUID(), extra.purged ? NOW : null, createdAt],
    );

  describe("Needs attention", () => {
    it("shows only the rows the admin may open, and refuses an admin who may open none", async () => {
      const all = actor("view-orders", "view-payment-reconciliation", "review-cancellation-requests", "moderate-reviews", "manage-shop-content");
      expect((await attention(all)).rows.map((row) => row.key)).toEqual(NEEDS_ATTENTION_ROW_KEYS);
      expect((await attention(actor("moderate-reviews"))).rows.map((row) => row.key)).toEqual(["reviews-awaiting-moderation"]);
      expect((await attention(actor("view-orders"))).rows.map((row) => row.key)).toEqual(["refunds-awaiting-completion", "paid-orders-awaiting-processing"]);
      await expect(attention(actor("manage-brands"))).rejects.toMatchObject({ statusCode: 403 });
    });

    it("splits the Orders needs-action count into refunds and paid orders without changing the badge's total", async () => {
      const f = orders();
      await f.order({ state: "paid", paidAt: hoursAgo(50) });
      await f.order({ state: "paid", paidAt: hoursAgo(3) });
      await f.order({ state: "paid", paidAt: hoursAgo(1) });
      await f.order({ state: "cancelled", paidAt: hoursAgo(30) });
      await f.order({ state: "cancelled", paidAt: hoursAgo(20) });
      await f.order({ state: "cancelled" }); // cancelled before paying: not a refund
      await f.order({ state: "processing" });
      await f.order({ state: "refunded" });
      const viewer = actor("view-orders");
      const counts = await getNavCounts({ db: fx.db }, viewer);
      const refunds = (await rowOf(viewer, "refunds-awaiting-completion"))!;
      const paid = (await rowOf(viewer, "paid-orders-awaiting-processing"))!;
      expect([refunds.count, paid.count]).toEqual([2, 3]);
      expect(refunds.count + paid.count).toBe(counts.ordersNeedingAction);
      expect(counts.ordersNeedingAction).toBe(5);
    });

    it("dates each row's oldest item and counts the refunds waiting for bank details", async () => {
      const f = orders();
      const first = await f.order({ state: "paid", paidAt: hoursAgo(50) });
      await f.order({ state: "paid", paidAt: hoursAgo(3) });
      const refundOrder = await f.order({ state: "cancelled", paidAt: hoursAgo(30) });
      await f.refund({ orderId: refundOrder.id, method: "bank_transfer" });
      await f.order({ state: "cancelled", paidAt: hoursAgo(20) });
      const viewer = actor("view-orders");
      expect((await rowOf(viewer, "paid-orders-awaiting-processing"))!.oldestAt).toBe(hoursAgo(50).toISOString());
      expect(first.id).toBeDefined();
      const refunds = (await rowOf(viewer, "refunds-awaiting-completion"))!;
      expect(refunds.waitingForBankDetails).toBe(1);
      expect(refunds.oldestAt).not.toBeNull();
    });

    it("counts requests, reviews and messages like the badges, and a row with nothing waiting has no age", async () => {
      const f = orders();
      const reviews = createReviewFactory((sql, params) => fx.q(sql, params));
      const perfumeId = (await fx.perfume({ brandId: await fx.brand("House") })).id;
      const order = await f.order({ state: "paid" });
      await f.cancellationRequest({ orderId: order.id, status: "pending" });
      await f.cancellationRequest({ orderId: (await f.order({ state: "paid" })).id, status: "approved" });
      await reviews.review({ perfumeId, status: "pending" });
      await reviews.review({ perfumeId, status: "pending" });
      await reviews.review({ perfumeId, status: "verified" });
      await message(hoursAgo(5));
      await message(hoursAgo(2));
      await message(hoursAgo(9), { purged: true });
      const everything = actor("review-cancellation-requests", "moderate-reviews", "manage-shop-content", "view-payment-reconciliation");
      const counts = await getNavCounts({ db: fx.db }, everything);
      const result = await attention(everything);
      const byKey = Object.fromEntries(result.rows.map((row) => [row.key, row]));
      expect(byKey["cancellation-requests"]!.count).toBe(counts.pendingCancellationRequests);
      expect(byKey["reviews-awaiting-moderation"]!.count).toBe(counts.pendingReviews);
      expect(byKey["contact-messages"]!.count).toBe(counts.newContactMessages);
      expect(byKey["payments-needing-review"]!.count).toBe(counts.openReconciliationCases);
      expect([byKey["cancellation-requests"]!.count, byKey["reviews-awaiting-moderation"]!.count, byKey["contact-messages"]!.count]).toEqual([1, 2, 2]);
      expect(byKey["contact-messages"]!.oldestAt).toBe(hoursAgo(5).toISOString());
      expect(byKey["payments-needing-review"]).toEqual({ key: "payments-needing-review", count: 0, oldestAt: null });
    });

    it("counts only the needs-review reconciliation cases, like the badge", async () => {
      const f = orders();
      const order = await f.order({ state: "pending_payment" });
      const intentId = await f.orderIntent({ orderId: order.id });
      await f.reconciliationCase({ intentId, reason: "unknown", kind: "order" });
      const viewer = actor("view-payment-reconciliation");
      const row = (await rowOf(viewer, "payments-needing-review"))!;
      expect(row.count).toBe((await getNavCounts({ db: fx.db }, viewer)).openReconciliationCases);
      expect(row.count).toBe(1);
      expect(row.oldestAt).not.toBeNull();
    });
  });

  describe("the preferences read", () => {
    it("computes the default from the registry for an admin with no row, filtered by permission", async () => {
      const everything = await getDashboard({ db: fx.db }, actor("view-orders"));
      expect(everything).toEqual({
        modules: [
          { key: "needs-attention", width: "full", fill: false },
          { key: "sales-summary", width: "third", fill: false },
          { key: "order-pipeline", width: "third", fill: false },
          { key: "payment-health", width: "third", fill: false },
          { key: "sales-trend", width: "full", fill: false },
          { key: "top-perfumes", width: "half", fill: false },
          { key: "customers", width: "half", fill: false },
        ],
        isDefault: true,
        ranges: { "sales-summary": "today", "order-pipeline": "last-30-days", "payment-health": "last-7-days", "sales-trend": "last-30-days", "top-perfumes": "last-30-days", customers: "last-30-days" },
        chartStyle: "soft",
        arrangementUpdatedAt: null,
        pickerModules: ["needs-attention", "sales-summary", "order-pipeline", "payment-health", "sales-trend", "top-perfumes", "customers"],
      });
      const none = await getDashboard({ db: fx.db }, actor("manage-brands"));
      expect(none.modules).toEqual([]);
      expect(none.pickerModules).toEqual([]);
    });

    it("treats a row with a null arrangement as the default and keeps the stored Chart style", async () => {
      const who = actor("moderate-reviews");
      await fx.q("INSERT INTO users (id, phone_e164) VALUES ($1, '+989120004444')", [who.userId]);
      await fx.q("INSERT INTO admin_dashboard_preferences (admin_user_id, chart_style) VALUES ($1, 'glow')", [who.userId]);
      const result = await getDashboard({ db: fx.db }, who);
      expect(result).toMatchObject({
        isDefault: true,
        chartStyle: "glow",
        modules: [
          { key: "needs-attention", width: "full", fill: false },
          { key: "reviews", width: "half", fill: false },
        ],
      });
    });

    it("repairs a stored arrangement on read without failing, and never touches another admin's row", async () => {
      const who = actor("view-orders");
      const other = actor("view-orders");
      for (const id of [who.userId, other.userId]) await fx.q("INSERT INTO users (id, phone_e164) VALUES ($1, $2)", [id, `+98912000${Math.floor(1000 + Math.random() * 8999)}`]);
      await fx.q("INSERT INTO admin_dashboard_preferences (admin_user_id, arrangement, arrangement_updated_at) VALUES ($1, $2::jsonb, $3)", [
        who.userId,
        JSON.stringify({ version: 1, modules: [{ key: "retired-module", width: "half", fill: true }, { key: "needs-attention", width: "huge", fill: true }, { key: "needs-attention", width: "third", fill: false }] }),
        NOW,
      ]);
      const result = await getDashboard({ db: fx.db }, who);
      expect(result.isDefault).toBe(false);
      expect(result.modules).toEqual([{ key: "needs-attention", width: "full", fill: true }]);
      expect(result.arrangementUpdatedAt).toBe(NOW.toISOString());
      expect((await getDashboard({ db: fx.db }, other)).isDefault).toBe(true);
    });

    it("repairs a document that is not version 1 to the default", async () => {
      const who = actor("view-orders");
      await fx.q("INSERT INTO users (id, phone_e164) VALUES ($1, '+989120005555')", [who.userId]);
      await fx.q("INSERT INTO admin_dashboard_preferences (admin_user_id, arrangement) VALUES ($1, $2::jsonb)", [who.userId, JSON.stringify({ version: 9, modules: "nope" })]);
      expect((await getDashboard({ db: fx.db }, who)).modules.map((entry) => entry.key)).toEqual(["needs-attention", "sales-summary", "order-pipeline", "payment-health", "sales-trend", "top-perfumes", "customers"]);
    });
  });
});
