// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { getReport } from "../../server/services/admin-reports.service";
import type { AdminActor } from "../../server/services/authorization";
import { createAnalyticsCache } from "../../server/utils/analytics-cache";
import { REPORT_KEYS, REPORT_PERMISSIONS, type ReportKey } from "../../shared/constants/analytics";
import { createOrderFactory } from "../fixtures/order-factory";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The seven reports besides Sales (admin-analytics spec "Report contents", "Reports permissions", "API contract"), on real
// PostgreSQL. Tehran is UTC+3:30: 2 Nov 2026 10:30 UTC is 14:00 that day, and "last 30 days" ends today.
dbSuite("reports besides sales", () => {
  const fx = useCatalogFixtures();
  const NOW = new Date("2026-11-02T10:30:00.000Z");
  const day = (daysAgo: number, hour = 9) => new Date(NOW.getTime() - daysAgo * 86_400_000 - (10.5 - hour) * 3_600_000);
  const SCRATCH = [
    "payment_reconciliation_cases", "wallet_ledger_entries", "wallet_holds", "wallet_accounts", "order_refunds", "refund_destinations", "order_cancellation_requests",
    "payment_attempts", "payment_intents", "order_state_history", "order_items", "orders",
  ];
  afterEach(async () => {
    for (const table of SCRATCH) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  const actor = (...permissions: string[]): AdminActor => ({ userId: crypto.randomUUID(), permissions, isSuper: false, has: (key) => permissions.includes(key) });
  const analyst = (key: ReportKey) => actor("view-analytics", REPORT_PERMISSIONS[key]);
  const factory = createOrderFactory((sql, params) => fx.q(sql, params));
  const wallet = createWalletFactory((sql, params) => fx.q(sql, params));
  const get = (key: ReportKey, query: Record<string, unknown> = {}, who = analyst(key), cache = createAnalyticsCache()) => getReport({ db: fx.db, cache, now: () => NOW }, who, key, query);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const read = async (key: ReportKey, query: Record<string, unknown> = {}): Promise<any> => get(key, query);
  const history = (orderId: string, from: string, to: string, at: Date) =>
    fx.q("INSERT INTO order_state_history (order_id, from_state, to_state, actor_type, created_at) VALUES ($1,$2,$3,'system',$4)", [orderId, from, to, at]);
  const paid = (total: number, paidAt: Date, extra: Parameters<typeof factory.order>[0] = {}) => factory.order({ state: "paid", paidAt, deliveryChargeToman: 0, lines: [{ unitPriceToman: total }], ...extra });

  it("answers 403 without view-analytics or the report's own key (before the cache), and 404 for an unknown key", async () => {
    for (const key of REPORT_KEYS) {
      const cache = createAnalyticsCache();
      await get(key, {}, analyst(key), cache);
      await expect(get(key, {}, actor(REPORT_PERMISSIONS[key]), cache)).rejects.toMatchObject({ statusCode: 403 });
      await expect(get(key, {}, actor("view-analytics"), cache)).rejects.toMatchObject({ statusCode: 403 });
    }
    await expect(getReport({ db: fx.db, now: () => NOW }, actor("view-analytics"), "reviews", {})).rejects.toMatchObject({ statusCode: 404 });
  });

  it("answers a fresh shop with zeros, nulls and empty lists in every report", async () => {
    for (const key of REPORT_KEYS) {
      const result = await read(key);
      expect(result.report).toBe(key);
      expect(result.period.to).toBe("2026-11-02");
      expect(result.chart?.series?.length ?? 1).toBeGreaterThan(0);
    }
    const products = await read("products");
    expect(products.figures.bottlesSold).toEqual({ current: 0, previous: 0 });
    expect(products.topPerfumes).toEqual([]);
    expect(products.now.noSales).toEqual({ total: 0, perfumes: [] });
    expect((await read("payments")).figures.gatewayOrders).toEqual({ current: null, previous: null });
    expect((await read("orders")).figures.completionRate.current).toBeNull();
    expect((await read("discounts")).figures.costShare.current).toBeNull();
    expect((await read("cancellations")).now.refundsPending).toEqual({ count: 0, toman: 0, waitingForBankDetails: 0 });
  });

  it("422 for an invalid custom range", async () => {
    await expect(get("products", { from: "2026-12-01", to: "2026-12-05" })).rejects.toMatchObject({ statusCode: 422 });
  });

  it("Products: bottles net of a reversal, perfumes sold, top perfumes, most favorited, counts and the 90-day no-sales list", async () => {
    await paid(1000, day(2));
    const reversed = await paid(2000, day(5), { lines: [{ unitPriceToman: 2000, quantity: 2 }] });
    await history(reversed.id, "paid", "cancelled", day(1));
    await fx.q("UPDATE orders SET state = 'cancelled' WHERE id = $1", [reversed.id]);
    const brand = await fx.brand("B");
    const popular = await fx.perfume({ brandId: brand, name: "Popular", publishedAt: day(100) });
    const old = await fx.perfume({ brandId: brand, name: "Old", publishedAt: day(200), availability: "unavailable" });
    await fx.perfume({ brandId: brand, name: "Recent", publishedAt: day(10) });
    await fx.perfume({ brandId: brand, name: "Draft", status: "draft" });
    await fx.q("INSERT INTO favorites (user_id, perfume_id) VALUES ($1,$2)", [await fx.user(), popular.id]);
    await fx.q("INSERT INTO favorites (user_id, perfume_id) VALUES ($1,$2)", [await fx.user(), popular.id]);
    const report = await read("products");
    // +1 (paid 2 days ago) +2 -2 (paid 5 days ago, reversed 1 day ago) = 1 bottle; one perfume still has a bottle.
    expect(report.figures.bottlesSold.current).toBe(1);
    expect(report.figures.perfumesSold.current).toBe(1);
    expect(report.topPerfumes).toHaveLength(1);
    expect(report.topPerfumes[0]).toMatchObject({ bottles: 1, netSalesToman: 1000 });
    expect(report.mostFavorited[0]).toMatchObject({ perfumeId: popular.id, favorites: 2 });
    expect(report.now.counts).toEqual({ published: 3, draft: 3, archived: 0, unavailable: 1 }); // the draft and the two perfumes the order factory made are drafts
    expect(report.now.counts.published).toBe(3);
    // Recent was published 10 days ago and is left out; the others, published at least 90 days ago with no recent sale, are listed.
    expect(report.now.noSales.perfumes.map((row: { perfumeId: string }) => row.perfumeId).sort()).toEqual([popular.id, old.id].sort());
    expect(report.now.noSales.perfumes.find((row: { perfumeId: string }) => row.perfumeId === old.id).unavailable).toBe(true);
    expect(report.chart.series[0].values.reduce((sum: number, value: number) => sum + value, 0)).toBe(1);
  });

  it("Customers: new accounts, new customers, returning rate and accounts now", async () => {
    const returning = await fx.user();
    const newcomer = await fx.user();
    const disabled = await fx.user("disabled");
    for (const id of [returning, newcomer, disabled]) await fx.q("UPDATE users SET created_at = $2 WHERE id = $1", [id, day(3)]);
    await paid(500, day(60), { userId: returning });
    await paid(500, day(4), { userId: returning });
    await paid(500, day(2), { userId: newcomer });
    const report = await read("customers");
    expect(report.figures.newAccounts.current).toBe(3);
    expect(report.figures.newCustomers.current).toBe(1);
    expect(report.figures.returningRate.current).toBe(50);
    expect(report.newCustomersChart.series[0].values.reduce((sum: number, value: number) => sum + value, 0)).toBe(1);
    expect(report.now.accounts).toMatchObject({ all: 3, disabled: 1, admins: 0 });
  });

  it("Orders & fulfilment: completion, median and 90th percentile time to ship, statuses and the oldest paid order", async () => {
    const created = (daysAgo: number) => ({ createdAt: day(daysAgo) });
    await paid(100, day(3), created(3));
    await factory.order({ state: "expired", ...created(3) });
    for (const [hours, daysAgo] of [[10, 4], [20, 3], [40, 2]] as const) {
      const shipped = await paid(100, new Date(day(daysAgo).getTime()), created(daysAgo));
      await history(shipped.id, "processing", "shipped", new Date(day(daysAgo).getTime() + hours * 3_600_000));
      await fx.q("UPDATE orders SET state = 'shipped' WHERE id = $1", [shipped.id]);
    }
    const report = await read("orders");
    expect(report.figures.completionRate.current).toBe(80); // 4 paid of 5 decided
    expect(report.figures.medianHoursToShip.current).toBe(20);
    expect(report.figures.p90HoursToShip.current).toBe(36);
    expect(report.now.statuses).toHaveLength(8);
    expect(report.now.statuses.find((row: { state: string }) => row.state === "shipped").count).toBe(3);
    expect(report.now.oldestPaidAt).toBe(day(3).toISOString());
    expect(report.completionChart.series[0].kind).toBe("line");
  });

  it("Payments: gateway success of orders and top-ups, failure codes, manual returns and cases needing review", async () => {
    const user = await wallet.user();
    const orderAttempt = async (status: "redirected" | "failed", code: string | null, orderStatus: "settled" | "open" = "open") => {
      const placed = await paid(100, day(2));
      const intent = await factory.orderIntent({ orderId: placed.id, status: orderStatus });
      const id = await factory.attempt({ intentId: intent, status });
      await fx.q("UPDATE payment_attempts SET redirected_at = $2, safe_response_code = $3 WHERE id = $1", [id, day(2), code]);
      return { intent, id };
    };
    const ok = await orderAttempt("redirected", null, "settled");
    await fx.q("UPDATE payment_attempts SET status = 'succeeded', verified_at = now(), callback_received_at = now(), provider_reference = 'ref' WHERE id = $1", [ok.id]);
    await orderAttempt("failed", "-51");
    await orderAttempt("failed", "-51");
    const topup = await wallet.intent({ userId: user, kind: "wallet_topup", status: "settled" });
    const topupAttempt = await wallet.attempt({ intentId: topup, status: "failed" });
    await fx.q("UPDATE payment_attempts SET redirected_at = $2 WHERE id = $1", [topupAttempt, day(2)]);
    const review = await wallet.reconciliationCase({ intentId: await wallet.intent({ userId: user }), reason: "late_success" });
    expect(review).toBeTruthy();
    const returned = await wallet.reconciliationCase({ intentId: await wallet.intent({ userId: user }), reason: "late_success" });
    const destination = (await fx.q("INSERT INTO refund_destinations (user_id, kind, envelope) VALUES ($1,'iban',$2) RETURNING id", [user, Buffer.from("envelope")]))[0].id;
    await fx.q("UPDATE payment_reconciliation_cases SET status = 'resolved', resolution = 'manual_return', resolved_by = $2, resolved_at = $3, evidence_reference = 'e', resolution_reason = 'r', confirmed_amount_toman = 100000, external_reference = 'x', transferred_on = current_date, refund_destination_id = $4 WHERE id = $1", [returned, user, day(1), destination]);
    const report = await read("payments");
    expect(report.split.orders).toEqual({ succeeded: 1, finished: 3 });
    expect(report.figures.gatewayOrders.current).toBe(33.3);
    expect(report.figures.manualReturns.count.current).toBe(1);
    expect(report.split.topups).toEqual({ succeeded: 0, finished: 1 });
    expect(report.figures.gatewayTopups.current).toBe(0);
    expect(report.failureCodes[0]).toEqual({ code: "-51", count: 2 });
    expect(report.now.needsReview.count).toBe(1);
    expect(report.chart.series[0].kind).toBe("line");
  });

  it("Cancellations & refunds: requests by reason, cancelled-after-payment rate, refunds pending and completed by method", async () => {
    const one = await paid(1000, day(3));
    const two = await paid(1000, day(3));
    await paid(1000, day(3));
    await factory.cancellationRequest({ orderId: one.id, reason: "changed_mind" });
    await factory.cancellationRequest({ orderId: two.id, reason: "changed_mind", status: "approved" });
    await fx.q("UPDATE order_cancellation_requests SET created_at = $1", [day(2)]);
    for (const placed of [one, two]) {
      await history(placed.id, "paid", "cancelled", day(1));
      await fx.q("UPDATE orders SET state = 'cancelled' WHERE id = $1", [placed.id]);
    }
    await factory.refund({ orderId: two.id, method: "wallet", completed: true });
    await fx.q("UPDATE order_refunds SET completed_at = $1", [day(1)]);
    const report = await read("cancellations");
    expect(report.figures.requests.current).toBe(2);
    expect(report.byReason).toEqual([{ reason: "changed_mind", count: 2 }]);
    expect(report.figures.cancelledAfterPaymentRate.current).toBe(66.7);
    expect(report.completedByMethod).toEqual([{ method: "wallet", count: 1, toman: 1000 }]);
    expect(report.figures.refundsCompleted.count.current).toBe(1);
    expect(report.now.refundsPending).toMatchObject({ count: 2, toman: 2000 });
  });

  it("Wallet: money owed and held now, and every flow kept apart", async () => {
    const owner = await wallet.user();
    const account = await wallet.account({ userId: owner });
    await wallet.post({ accountId: account, type: "topup_credit", amountToman: 5000, createdAt: day(2) });
    await wallet.post({ accountId: account, type: "order_debit", amountToman: -1500, createdAt: day(2) });
    await wallet.post({ accountId: account, type: "refund_credit", amountToman: 700, createdAt: day(1) });
    await wallet.post({ accountId: account, type: "adjustment", amountToman: 300, createdAt: day(1) });
    await wallet.post({ accountId: account, type: "adjustment", amountToman: -200, createdAt: day(1) });
    await wallet.hold({ accountId: account, amountToman: 400 });
    const report = await read("wallet");
    expect(report.now).toEqual({ owedToman: 4300, heldToman: 400 });
    expect(report.figures).toEqual({ topUps: { current: 5000, previous: 0 }, spent: { current: 1500, previous: 0 } });
    expect(report.flows).toMatchObject({ refundsToWallet: { current: 700 }, adminCredits: { current: 300 }, adminDebits: { current: 200 } });
    expect(report.chart.series.map((series: { key: string }) => series.key)).toEqual(["topUps", "spent"]);
    expect(report.chart.series[0].previous).toBeNull();
  });

  it("Discounts & promotions: discount given, cost share, orders with a code, per code and per promotion", async () => {
    const first = await paid(1000, day(2));
    await fx.q("UPDATE orders SET discount_code = 'SAVE10', discount_percentage = 10, discount_qualifying_subtotal_toman = merchandise_subtotal_toman, discount_toman = 100, payable_total_toman = payable_total_toman - 100 WHERE id = $1", [first.id]);
    const second = await paid(900, day(2));
    await fx.q("UPDATE order_items SET list_unit_price_toman = 1000, promotion_id = $2, promotion_title_fa = 'ف', promotion_title_en = 'Autumn', promotion_percentage = 10 WHERE order_id = $1", [second.id, (await fx.q("INSERT INTO promotions (title_fa, title_en, percentage, starts_at, ends_at) VALUES ('ف','Autumn',10,$1,$2) RETURNING id", [day(30), day(-30)]))[0].id]);
    await fx.q("UPDATE orders SET list_subtotal_toman = list_subtotal_toman + 100, promotion_savings_toman = 100 WHERE id = $1", [second.id]);
    const report = await read("discounts");
    expect(report.figures.discountGiven.current).toBe(100);
    expect(report.figures.costShare.current).toBe(5.3); // 100 of 1,900 merchandise
    expect(report.figures.ordersWithCode.current).toBe(50);
    expect(report.figures.promotionSavings.current).toBe(100);
    expect(report.codes).toEqual([{ code: "SAVE10", redemptions: 1, salesToman: 900, discountToman: 100 }]);
    expect(report.promotions).toHaveLength(1);
    expect(report.promotions[0]).toMatchObject({ titleEn: "Autumn", bottles: 1, revenueToman: 900, savingsToman: 100 });
  });
});
