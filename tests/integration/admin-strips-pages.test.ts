// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { getStrip } from "../../server/services/admin-strips.service";
import type { AdminActor } from "../../server/services/authorization";
import { createAnalyticsCache } from "../../server/utils/analytics-cache";
import { createDiscountFactory } from "../fixtures/discount-factory";
import { createOrderFactory } from "../fixtures/order-factory";
import { createReviewFactory } from "../fixtures/review-factory";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The strips of the other nine pages (admin-analytics spec "Analytics strips on admin pages", "API contract"), on real PostgreSQL:
// the page's own permission (before the cache), a figure left out without its extra key, the record strips' `id`, and the figures.
// Tehran is UTC+3:30: 2 Nov 2026 10:30 UTC is 14:00 that day.
dbSuite("analytics strips of the other pages", () => {
  const fx = useCatalogFixtures();
  const NOW = new Date("2026-11-02T10:30:00.000Z");
  const ago = (days: number, hour = 9) => new Date(NOW.getTime() - days * 86_400_000 - (10.5 - hour) * 3_600_000);
  const SCRATCH = [
    "payment_reconciliation_cases", "refund_destinations", "wallet_ledger_entries", "wallet_holds", "wallet_accounts", "order_cancellation_requests",
    "payment_attempts", "payment_intents", "discount_reservations", "discount_codes", "order_state_history", "order_items", "orders",
  ];
  afterEach(async () => {
    for (const table of SCRATCH) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  const run = (sql: string, params?: unknown[]) => fx.q(sql, params);
  const actor = (...permissions: string[]): AdminActor => ({ userId: crypto.randomUUID(), permissions, isSuper: false, has: (key) => permissions.includes(key) });
  const orders = createOrderFactory(run);
  const wallet = createWalletFactory(run);
  const reviews = createReviewFactory(run);
  const discounts = createDiscountFactory(run);
  const get = (key: string, who: AdminActor, query: Record<string, unknown> = {}, cache = createAnalyticsCache()) => getStrip({ db: fx.db, cache, now: () => NOW }, who, key, query);
  const figures = async (key: string, who: AdminActor, query: Record<string, unknown> = {}) => Object.fromEntries((await get(key, who, query)).figures.map((figure) => [figure.key, figure]));
  const paid = (total: number, paidAt: Date) => orders.order({ state: "paid", paidAt, deliveryChargeToman: 0, lines: [{ unitPriceToman: total }] });
  const perfume = async (options: { status?: "draft" | "published" | "archived"; availability?: "available" | "unavailable"; publishedAt?: Date } = {}) =>
    (await fx.perfume({ brandId: await fx.brand(`Brand ${crypto.randomUUID()}`), ...options })).id;

  const PAGES = [
    ["products", "view-products"],
    ["reviews", "moderate-reviews"],
    ["cancellation-requests", "review-cancellation-requests"],
    ["payment-reconciliation", "view-payment-reconciliation"],
    ["wallets", "view-wallets"],
    ["discounts", "manage-discounts"],
  ] as const;

  it("needs only the page's own permission, checked before the cache, never view-analytics", async () => {
    for (const [key, permission] of PAGES) {
      const cache = createAnalyticsCache();
      await get(key, actor(permission), {}, cache);
      await expect(get(key, actor("view-analytics"), {}, cache)).rejects.toMatchObject({ statusCode: 403 });
      await expect(get(key, actor("view-analytics", "view-orders", "view-wallet-transactions"), {}, cache)).rejects.toMatchObject({ statusCode: 403 });
    }
  });

  it("a record's strip takes the id of an existing record and answers 404 for a missing, malformed or unknown one", async () => {
    const id = await perfume();
    await get("product", actor("view-products"), { id });
    await expect(get("product", actor("view-products"))).rejects.toMatchObject({ statusCode: 404 });
    await expect(get("product", actor("view-products"), { id: "nope" })).rejects.toMatchObject({ statusCode: 404 });
    await expect(get("product", actor("view-products"), { id: crypto.randomUUID() })).rejects.toMatchObject({ statusCode: 404 });
    await expect(get("discount", actor("manage-discounts"), { id: crypto.randomUUID() })).rejects.toMatchObject({ statusCode: 404 });
    await expect(get("promotion", actor("manage-discounts"), { id: crypto.randomUUID() })).rejects.toMatchObject({ statusCode: 404 });
    await expect(get("product", actor("manage-discounts"), { id })).rejects.toMatchObject({ statusCode: 403 });
  });

  it("Products: Published, Draft and Unavailable now; Perfumes with no sales needs view-orders and is left out without it", async () => {
    await perfume({ publishedAt: ago(200) }); // published long ago, never sold
    await perfume({ publishedAt: ago(200), availability: "unavailable" });
    await perfume(); // published just now: inside the 90-day grace
    await perfume({ status: "draft" });
    const sold = await perfume({ publishedAt: ago(200) });
    const order = await paid(1000, ago(5));
    await run("UPDATE order_items SET perfume_id = $1 WHERE order_id = $2", [sold, order.id]);
    const without = await get("products", actor("view-products"));
    expect(without.figures.map((figure) => [figure.key, figure.window, figure.value])).toEqual([
      ["published", "now", 4],
      ["draft", "now", 2], // the draft plus the one the order factory made for the sold line before it was moved
      ["unavailable", "now", 1],
    ]);
    const full = await figures("products", actor("view-products", "view-orders"));
    expect(full.noSales).toMatchObject({ window: "last-90-days", value: 2 });
  });

  it("Product edit: bottles sold with a sparkline and net sales need view-orders; favorites and the average ranking do not", async () => {
    const id = await perfume();
    const other = await perfume();
    const order = await orders.order({ state: "paid", paidAt: ago(3), deliveryChargeToman: 0, lines: [{ unitPriceToman: 1000, quantity: 2 }] });
    await run("UPDATE order_items SET perfume_id = $1 WHERE order_id = $2", [id, order.id]);
    const previousOrder = await orders.order({ state: "paid", paidAt: ago(40), deliveryChargeToman: 0, lines: [{ unitPriceToman: 500 }] });
    await run("UPDATE order_items SET perfume_id = $1 WHERE order_id = $2", [id, previousOrder.id]);
    const elsewhere = await paid(9000, ago(2));
    await run("UPDATE order_items SET perfume_id = $1 WHERE order_id = $2", [other, elsewhere.id]);
    const fan = await wallet.user();
    await run("INSERT INTO favorites (user_id, perfume_id) VALUES ($1,$2)", [fan, id]);
    await reviews.review({ perfumeId: id, ranking: 5, verifiedAt: ago(1) });
    await reviews.review({ perfumeId: id, ranking: 2, verifiedAt: ago(100) });
    await reviews.review({ perfumeId: other, ranking: 1 });
    await reviews.review({ perfumeId: id, ranking: 1, status: "pending" });

    const without = await get("product", actor("view-products"), { id });
    expect(without.figures.map((figure) => figure.key)).toEqual(["favorites", "averageRanking"]);
    const full = await figures("product", actor("view-products", "view-orders"), { id });
    expect(full.bottlesSold).toMatchObject({ kind: "count", window: "last-30-days", value: 2, previous: 1 });
    expect(full.bottlesSold!.sparkline).toHaveLength(30);
    expect(full.bottlesSold!.sparkline!.reduce((sum, n) => sum + n, 0)).toBe(2);
    expect(full.netSales).toMatchObject({ kind: "money", value: 2000, previous: 500 });
    expect(full.favorites).toMatchObject({ window: "now", value: 1, previous: null });
    expect(full.averageRanking).toMatchObject({ kind: "ranking", window: "all-time", value: 3.5, count: 2 });
  });

  it("Reviews: the pending queue with its oldest age, the average ranking with its count, and the 1–2 rankings of 30 days", async () => {
    const id = await perfume();
    const none = await figures("reviews", actor("moderate-reviews"));
    expect(none.pending).toMatchObject({ value: 0, oldestAt: null });
    expect(none.averageRanking).toMatchObject({ value: null, count: 0 });
    await reviews.review({ perfumeId: id, status: "pending", createdAt: ago(4) });
    await reviews.review({ perfumeId: id, status: "pending", createdAt: ago(1) });
    await reviews.review({ perfumeId: id, ranking: 1, verifiedAt: ago(2) });
    await reviews.review({ perfumeId: id, ranking: 2, verifiedAt: ago(3) });
    await reviews.review({ perfumeId: id, ranking: 5, verifiedAt: ago(50) });
    const result = await figures("reviews", actor("moderate-reviews"));
    expect(result.pending).toMatchObject({ window: "now", value: 2, previous: null });
    expect(result.pending!.oldestAt).toBe(ago(4).toISOString());
    expect(result.averageRanking).toMatchObject({ window: "all-time", value: 2.7, count: 3 });
    expect(result.lowRankings).toMatchObject({ window: "last-30-days", value: 2, previous: 0 });
  });

  it("Cancellation requests: pending with its oldest age, requests, the top reason and the cancelled-after-payment rate", async () => {
    const empty = await figures("cancellation-requests", actor("review-cancellation-requests"));
    expect(empty.topReason).toMatchObject({ kind: "reason", text: null });
    expect(empty.cancelledAfterPayment).toMatchObject({ kind: "percent", value: null });
    const request = async (reason: string, at: Date, status: "pending" | "approved" = "pending") => {
      const order = await paid(1000, ago(10));
      const id = await orders.cancellationRequest({ orderId: order.id, reason, status });
      await run("UPDATE order_cancellation_requests SET created_at = $2 WHERE id = $1", [id, at]);
      return order;
    };
    await request("changed_mind", ago(6));
    await request("changed_mind", ago(2));
    const cancelled = await request("found_cheaper", ago(1), "approved");
    await run("INSERT INTO order_state_history (order_id, from_state, to_state, actor_type, created_at) VALUES ($1,'paid','cancelled','system',$2)", [cancelled.id, ago(1)]);
    const result = await figures("cancellation-requests", actor("review-cancellation-requests"));
    expect(result.pending).toMatchObject({ window: "now", value: 2 });
    expect(result.pending!.oldestAt).toBe(ago(6).toISOString());
    expect(result.requests).toMatchObject({ value: 3, previous: 0 });
    expect(result.topReason).toMatchObject({ text: "changed_mind" });
    expect(result.cancelledAfterPayment).toMatchObject({ kind: "percent", value: 33.3 });
  });

  it("Payment reconciliation: the cases that need review with the oldest age, and the manual returns of 30 days as a count and as Toman", async () => {
    const user = await wallet.user();
    const needs = await wallet.reconciliationCase({ intentId: await wallet.intent({ userId: user }), reason: "late_success" });
    await run("UPDATE payment_reconciliation_cases SET opened_at = $2 WHERE id = $1", [needs, ago(3)]);
    const returned = await wallet.reconciliationCase({ intentId: await wallet.intent({ userId: user }), reason: "late_success" });
    const destination = (await run("INSERT INTO refund_destinations (user_id, kind, envelope) VALUES ($1,'iban',$2) RETURNING id", [user, Buffer.from("envelope")]))[0]!.id;
    await run(
      "UPDATE payment_reconciliation_cases SET status = 'resolved', resolution = 'manual_return', resolved_by = $2, resolved_at = $3, evidence_reference = 'e', resolution_reason = 'r', confirmed_amount_toman = 100000, external_reference = 'x', transferred_on = current_date, refund_destination_id = $4 WHERE id = $1",
      [returned, user, ago(1), destination],
    );
    const result = await figures("payment-reconciliation", actor("view-payment-reconciliation"));
    expect(result.needsReview).toMatchObject({ window: "now", value: 1 });
    expect(result.needsReview!.oldestAt).toBe(ago(3).toISOString());
    expect(result.manualReturnsCount).toMatchObject({ window: "last-30-days", value: 1, previous: 0 });
    expect(result.manualReturnsToman).toMatchObject({ kind: "money", value: 100000, previous: 0 });
  });

  it("Wallets: Total balance and Total on hold now; Top-ups and Wallet spent need view-wallet-transactions and are left out without it", async () => {
    await wallet.account({ userId: await wallet.user(), postedBalanceToman: 700_000, heldTotalToman: 100_000 });
    await wallet.account({ userId: await wallet.user(), postedBalanceToman: 300_000, heldTotalToman: 50_000 });
    const without = await get("wallets", actor("view-wallets"));
    expect(without.figures.map((figure) => [figure.key, figure.window, figure.value])).toEqual([
      ["totalBalance", "now", 1_000_000],
      ["totalOnHold", "now", 150_000],
    ]);
    const accountId = await wallet.account({ userId: await wallet.user() });
    await wallet.post({ accountId, type: "topup_credit", amountToman: 400_000, createdAt: ago(2) });
    const full = await figures("wallets", actor("view-wallets", "view-wallet-transactions"));
    expect(full.topUps).toMatchObject({ kind: "money", window: "last-30-days", value: 400_000 });
    expect(full.spent).toMatchObject({ value: 0 });
  });

  it("Discounts: Discount given, the share of orders with a code and Promotion savings over 30 days", async () => {
    const none = await figures("discounts", actor("manage-discounts"));
    expect(none.ordersWithCode).toMatchObject({ kind: "percent", value: null });
    const withCode = await orders.order({ state: "paid", paidAt: ago(2), deliveryChargeToman: 0, lines: [{ unitPriceToman: 1000 }] });
    await run("UPDATE orders SET discount_code = 'SAVE', discount_percentage = 10, discount_qualifying_subtotal_toman = 1000, discount_toman = 100, payable_total_toman = 900 WHERE id = $1", [withCode.id]);
    await paid(1000, ago(1));
    const result = await figures("discounts", actor("manage-discounts"));
    expect(result.discountGiven).toMatchObject({ kind: "money", value: 100, previous: 0 });
    expect(result.ordersWithCode).toMatchObject({ kind: "percent", value: 50 });
    expect(result.promotionSavings).toMatchObject({ value: 0 });
  });

  it("Discount code page: redemptions, sales and discount given since the code was created", async () => {
    const code = await discounts.discount({ code: "SPRING", createdAt: ago(10) });
    const redeem = async (at: Date, codeText: string) => {
      const order = await orders.order({ state: "paid", paidAt: at, deliveryChargeToman: 0, lines: [{ unitPriceToman: 1000 }] });
      await run("UPDATE orders SET discount_code = $2, discount_percentage = 10, discount_qualifying_subtotal_toman = 1000, discount_toman = 100, payable_total_toman = 900 WHERE id = $1", [order.id, codeText]);
    };
    await redeem(ago(5), "SPRING");
    await redeem(ago(4), "spring");
    await redeem(ago(3), "OTHER");
    await redeem(ago(20), "SPRING"); // before the code was created
    const result = await figures("discount", actor("manage-discounts"), { id: code.id });
    expect(result.redemptions).toMatchObject({ window: "since-created", value: 2, previous: null });
    expect(result.sales).toMatchObject({ kind: "money", value: 1800 });
    expect(result.discountGiven).toMatchObject({ value: 200 });
  });

  it("Promotion page: bottles, line revenue and savings given since it started", async () => {
    const promotion = (
      await run("INSERT INTO promotions (title_fa, title_en, percentage, starts_at, ends_at) VALUES ('ا','Autumn',20,$1,$2) RETURNING id", [ago(10), ago(-10)])
    )[0]!.id as string;
    const order = await orders.order({ state: "paid", paidAt: ago(3), deliveryChargeToman: 0, lines: [{ unitPriceToman: 800, quantity: 2 }] });
    await run("UPDATE order_items SET promotion_id = $2, promotion_title_fa = 'ا', promotion_title_en = 'Autumn', promotion_percentage = 20, list_unit_price_toman = 1000 WHERE order_id = $1", [order.id, promotion]);
    const result = await figures("promotion", actor("manage-discounts"), { id: promotion });
    expect(result.bottles).toMatchObject({ window: "since-started", value: 2, previous: null });
    expect(result.revenue).toMatchObject({ kind: "money", value: 1600 });
    expect(result.savings).toMatchObject({ value: 400 });
  });

  it("the period figures are cached for a minute and the 'now' figures are read live", async () => {
    const cache = createAnalyticsCache();
    const who = actor("review-cancellation-requests");
    expect((await get("cancellation-requests", who, {}, cache)).figures[0]!.value).toBe(0);
    const order = await paid(1000, ago(10));
    await orders.cancellationRequest({ orderId: order.id, reason: "changed_mind" });
    const again = (await get("cancellation-requests", who, {}, cache)).figures;
    expect(again[0]!.value).toBe(1); // pending now: live
    expect(again[1]!.value).toBe(0); // requests over 30 days: cached
  });
});
