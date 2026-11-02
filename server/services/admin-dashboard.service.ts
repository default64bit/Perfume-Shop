import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "../database/schema";
import type { Db } from "../database/types";
import { ORDER_STATES } from "../../shared/constants/database-enums";
import { MODULE_RANGE_KEYS, type ModuleRangeKey } from "../../shared/constants/analytics";
import { CANCELLATIONS_KEY, CUSTOMERS_KEY, DASHBOARD_MODULES, DISCOUNTS_PROMOTIONS_KEY, NEEDS_ATTENTION_ROWS, NEW_ACCOUNTS_KEY, ORDER_PIPELINE_KEY, PAYMENT_HEALTH_KEY, REVIEWS_KEY, SALES_SUMMARY_KEY, SALES_TREND_KEY, TOP_PERFUMES_KEY, WALLET_KEY, dashboardModule, needsAttentionRowPermission, type DashboardModuleDefinition } from "../../shared/constants/dashboard-modules";
import { CHART_STYLES, cancellationsSchema, customersSchema, discountsPromotionsSchema, newAccountsSchema, reviewsModuleSchema, topPerfumesSchema, walletModuleSchema, salesSummarySchema, type ChartStyle, type DashboardPreferences, orderPipelineSchema, paymentHealthSchema, salesTrendSchema, type NeedsAttentionModule, type NeedsAttentionRow, type OrderPipeline, type PaymentHealth, type SalesSummary, type SalesTrend, type Cancellations, type Customers, type DiscountsPromotions, type NewAccounts, type ReviewsModule, type TopPerfumes, type WalletModule } from "../../shared/schemas/admin-dashboard";
import { defaultLayout, isModuleVisible, mergeHiddenEntries, repairLayout, validateArrangement, visibleEntries } from "../../shared/utils/dashboard-layout";
import { countNeedsActionParts, countRefundsAwaitingBankDetails, oldestPaidAwaitingSince, oldestRefundAwaitingSince } from "../repositories/admin-orders.repository";
import { findPreferences, saveArrangement, upsertChartStyle, upsertRange } from "../repositories/admin-dashboard.repository";
import { countPendingReviews, oldestPendingReviewSince } from "../repositories/admin-reviews.repository";
import { countPending as countPendingRequests, oldestPendingSince as oldestPendingRequestSince } from "../repositories/cancellation-requests.repository";
import { countNewUnpurged, oldestNewUnpurgedSince } from "../repositories/contact-messages.repository";
import { countNeedsReview, oldestNeedsReviewSince } from "../repositories/reconciliation-cases.repository";
import { dayIso, dayNumber, resolveRange, startOfDay, tehranDay } from "../../shared/utils/business-calendar";
import { countOrdersByState, medianHoursToShip } from "../repositories/admin-fulfilment.repository";
import { gatewaySuccessOfOrders, paymentCompletion, type Ratio } from "../repositories/admin-payment-health.repository";
import { salesByDay } from "../repositories/admin-sales-trend.repository";
import { automaticBucketSize, bucketsOf } from "../../shared/utils/chart-buckets";
import { salesTotals } from "../repositories/admin-sales.repository";
import { topPerfumes } from "../repositories/admin-top-perfumes.repository";
import { accountsCreatedByDay, countAccounts, countAccountsCreated, customerFigures } from "../repositories/admin-customer-analytics.repository";
import { countCancellationRequests, discountTotals, latestLowReviews, reviewAverage, topCancellationReason, topDiscountCodes, walletFlows, walletOwed } from "../repositories/admin-shop-analytics.repository";
import { analyticsCache, analyticsTtl, type AnalyticsCache } from "../utils/analytics-cache";
import { DomainError } from "../utils/domain-errors";
import type { PermissionKey } from "../../shared/constants/permissions";
import type { AdminActor } from "./authorization";

const isRange = (value: unknown): value is ModuleRangeKey => typeof value === "string" && (MODULE_RANGE_KEYS as readonly string[]).includes(value);
const isStyle = (value: unknown): value is ChartStyle => typeof value === "string" && (CHART_STYLES as readonly string[]).includes(value);

/**
 * The signed-in admin's Dashboard (`GET /api/v1/admin/account/dashboard`): the stored arrangement repaired
 * leniently, or the computed default when nothing is stored, then filtered to the modules the admin may see.
 * Ranges come back with each offered module's default filled in; a stored range the module no longer offers
 * falls back to its default. Only the caller's own row is ever read.
 */
export async function getDashboard({ db }: { db: Db }, actor: AdminActor): Promise<DashboardPreferences> {
  const row = await findPreferences(db, actor.userId);
  const stored = row?.arrangement ?? null;
  const modules = visibleEntries(stored === null ? defaultLayout() : repairLayout(stored), actor.has);
  const storedRanges = row?.ranges && typeof row.ranges === "object" ? (row.ranges as Record<string, unknown>) : {};
  const ranges: Record<string, ModuleRangeKey> = {};
  for (const definition of DASHBOARD_MODULES as readonly DashboardModuleDefinition[]) {
    if (definition.defaultRange === null || !isModuleVisible(definition.key, actor.has)) continue;
    const range = storedRanges[definition.key];
    ranges[definition.key] = isRange(range) && definition.ranges.includes(range) ? range : definition.defaultRange;
  }
  return {
    modules,
    isDefault: stored === null,
    ranges,
    chartStyle: isStyle(row?.chartStyle) ? row.chartStyle : "soft",
    arrangementUpdatedAt: row?.arrangementUpdatedAt ? new Date(row.arrangementUpdatedAt).toISOString() : null,
    pickerModules: DASHBOARD_MODULES.filter((module) => isModuleVisible(module.key, actor.has)).map((module) => module.key),
  };
}

const iso = (date: Date | null) => date?.toISOString() ?? null;

/**
 * Needs attention: the work waiting now, one row per queue the admin may open. Each row is gated by the view
 * key of the page it links to and counted by the same repository function as that page's menu badge, so the
 * two always match (rows 2 and 3 together equal the Orders Needs action count). Live and never cached; 403
 * when the admin may see no row.
 */
export async function getNeedsAttention({ db }: { db: Db }, actor: AdminActor): Promise<NeedsAttentionModule> {
  const allowed = new Set(NEEDS_ATTENTION_ROWS.filter((row) => actor.has(needsAttentionRowPermission(row))).map((row) => row.key));
  if (allowed.size === 0) throw new DomainError(403, "Forbidden", "forbidden");
  const rows: NeedsAttentionRow[] = [];
  const orderParts = allowed.has("refunds-awaiting-completion") || allowed.has("paid-orders-awaiting-processing") ? await countNeedsActionParts(db) : null;
  for (const { key } of NEEDS_ATTENTION_ROWS) {
    if (!allowed.has(key)) continue;
    switch (key) {
      case "payments-needing-review": {
        const count = await countNeedsReview(db);
        rows.push({ key, count, oldestAt: count > 0 ? iso(await oldestNeedsReviewSince(db)) : null });
        break;
      }
      case "refunds-awaiting-completion": {
        const count = orderParts!.refundsAwaitingCompletion;
        rows.push(
          count > 0
            ? { key, count, oldestAt: iso(await oldestRefundAwaitingSince(db)), waitingForBankDetails: await countRefundsAwaitingBankDetails(db) }
            : { key, count, oldestAt: null, waitingForBankDetails: 0 },
        );
        break;
      }
      case "paid-orders-awaiting-processing": {
        const count = orderParts!.paidAwaitingProcessing;
        rows.push({ key, count, oldestAt: count > 0 ? iso(await oldestPaidAwaitingSince(db)) : null });
        break;
      }
      case "cancellation-requests": {
        const count = await countPendingRequests(db);
        rows.push({ key, count, oldestAt: count > 0 ? iso(await oldestPendingRequestSince(db)) : null });
        break;
      }
      case "reviews-awaiting-moderation": {
        const count = await countPendingReviews(db);
        rows.push({ key, count, oldestAt: count > 0 ? iso(await oldestPendingReviewSince(db)) : null });
        break;
      }
      case "contact-messages": {
        const count = await countNewUnpurged(db);
        rows.push({ key, count, oldestAt: count > 0 ? iso(await oldestNewUnpurgedSince(db)) : null });
        break;
      }
    }
  }
  return { rows };
}

/** Postgres cancels a statement over `statement_timeout` with SQLSTATE 57014; drivers may wrap it as a `cause`. */
const isStatementTimeout = (error: unknown): boolean => {
  for (let e = error as { code?: string; cause?: unknown } | undefined, depth = 0; e && depth < 4; e = e.cause as typeof e, depth++) if (e.code === "57014") return true;
  return false;
};

/** Connections a unit's independent queries may use at once; a report runs up to ten statements. */
const ANALYTICS_POOL_SIZE = 8;
const analyticsPools = new WeakMap<object, Db>();

/**
 * The analytics reads' own pool over the same server: every connection carries `statement_timeout = 5s`, so a unit's independent
 * queries run in parallel on separate connections and each is cut off at 5 s (ADR-0030). Built once per database handle.
 */
function analyticsDb(db: Db): Db | null {
  const client = (db as unknown as { $client?: pg.Pool }).$client;
  if (!client || typeof client.connect !== "function" || !client.options) return null;
  const cached = analyticsPools.get(client);
  if (cached) return cached;
  const pool = new pg.Pool({ ...client.options, max: ANALYTICS_POOL_SIZE, statement_timeout: 5000 });
  pool.on("error", () => undefined);
  const analytics = drizzle(pool, { schema, casing: "snake_case" });
  analyticsPools.set(client, analytics);
  return analytics;
}

/**
 * Runs an analytics read under a 5 s statement timeout (admin-analytics spec). A timeout fails only the unit asking:
 * `503 analytics_timeout`, which the module shows as "Couldn't load" with Retry. The queries of one unit may run in parallel
 * (each on its own connection); a database handle that is not a pool falls back to one transaction with `SET LOCAL`.
 */
export async function withAnalyticsTimeout<T>(db: Db, run: (reads: Db) => Promise<T>): Promise<T> {
  try {
    const reads = analyticsDb(db);
    if (reads) return await run(reads);
    return await db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL statement_timeout = '5s'`);
      return run(tx as unknown as Db);
    });
  } catch (error) {
    if (isStatementTimeout(error)) throw new DomainError(503, "Service Unavailable", "analytics_timeout");
    throw error;
  }
}

const RANGE_SEPARATOR = "|";

/**
 * Sales summary: Net sales (paid amount minus reversals, each on its own Tehran day), Paid orders and Average
 * order value (both gross), with the previous period's values. Permission is checked before the cache is read;
 * the cache key carries the resolved window, so a closed range never serves a different day's figures.
 */
export async function getSalesSummary(
  { db, cache = analyticsCache, now = () => new Date() }: { db: Db; cache?: AnalyticsCache; now?: () => Date },
  actor: AdminActor,
  rangeParam: unknown,
): Promise<SalesSummary> {
  if (!actor.has("view-orders")) throw new DomainError(403, "Forbidden", "forbidden");
  const definition = dashboardModule(SALES_SUMMARY_KEY)!;
  const key = isRange(rangeParam) && definition.ranges.includes(rangeParam) ? rangeParam : definition.defaultRange!;
  const resolved = resolveRange(key, now());
  const cacheKey = [SALES_SUMMARY_KEY, key, resolved.window.from.toISOString(), "auto"].join(RANGE_SEPARATOR);
  return cache.remember(cacheKey, analyticsTtl(resolved.includesToday), async () => {
    const [current, previous] = await withAnalyticsTimeout(db, (tx) => Promise.all([salesTotals(tx, resolved.window), salesTotals(tx, resolved.previous)]));
    const average = (paid: number, orders: number) => (orders > 0 ? Math.round(paid / orders) : null);
    return salesSummarySchema.parse({
      range: key,
      window: { from: resolved.window.from.toISOString(), to: resolved.window.to.toISOString() },
      previous: { from: resolved.previous.from.toISOString(), to: resolved.previous.to.toISOString() },
      includesToday: resolved.includesToday,
      netSales: { current: current.paidAmountToman - current.reversalsToman, previous: previous.paidAmountToman - previous.reversalsToman },
      paidOrders: { current: current.paidOrders, previous: previous.paidOrders },
      averageOrderValue: { current: average(current.paidAmountToman, current.paidOrders), previous: average(previous.paidAmountToman, previous.paidOrders) },
    });
  });
}

/**
 * Sales trend: Net sales per bucket for the range, in the automatic bucket size, with the bucket's paid orders.
 * Each Tehran day is netted on its own (paid that day minus reversals dated that day), so the buckets add up to
 * the Sales summary's Net sales for the same range.
 */
export async function getSalesTrend(
  { db, cache = analyticsCache, now = () => new Date() }: { db: Db; cache?: AnalyticsCache; now?: () => Date },
  actor: AdminActor,
  rangeParam: unknown,
): Promise<SalesTrend> {
  if (!actor.has("view-orders")) throw new DomainError(403, "Forbidden", "forbidden");
  const { resolved, common, cacheKey } = resolveModuleRange(SALES_TREND_KEY, rangeParam, now());
  const clock = now();
  return cache.remember(cacheKey, analyticsTtl(resolved.includesToday), async () => {
    const days = await withAnalyticsTimeout(db, (tx) => salesByDay(tx, resolved.window));
    const size = automaticBucketSize(dayNumber(resolved.lastDay) - dayNumber(resolved.firstDay) + 1);
    const today = new Date(tehranDay(clock) * 86_400_000).toISOString().slice(0, 10);
    const buckets = bucketsOf(resolved.firstDay, resolved.lastDay, size, today).map((bucket) => {
      let netSales = 0;
      let paidOrders = 0;
      for (const day of days) {
        if (day.day < bucket.from || day.day > bucket.to) continue;
        netSales += day.paidAmountToman - day.reversalsToman;
        paidOrders += day.paidOrders;
      }
      return { ...bucket, netSales, paidOrders };
    });
    return salesTrendSchema.parse({ range: common.range, includesToday: common.includesToday, bucketSize: size, buckets, totalNetSales: buckets.reduce((sum, bucket) => sum + bucket.netSales, 0) });
  });
}

const oneDecimal = (value: number) => Math.round(value * 10) / 10;
/** A percentage with one decimal, or null when there was nothing to measure (never 0%). */
const rateOf = ({ numerator, denominator }: Ratio): number | null => (denominator > 0 ? oneDecimal((numerator / denominator) * 100) : null);

/** The range a period module reads: the admin's choice when the module offers it, else its default, with the window it resolves to. */
function resolveModuleRange(moduleKey: string, rangeParam: unknown, now: Date) {
  const definition = dashboardModule(moduleKey)!;
  const key = isRange(rangeParam) && definition.ranges.includes(rangeParam) ? rangeParam : definition.defaultRange!;
  const resolved = resolveRange(key, now);
  const common = {
    range: key,
    window: { from: resolved.window.from.toISOString(), to: resolved.window.to.toISOString() },
    previous: { from: resolved.previous.from.toISOString(), to: resolved.previous.to.toISOString() },
    includesToday: resolved.includesToday,
  };
  return { key, resolved, common, cacheKey: [moduleKey, key, resolved.window.from.toISOString(), "auto"].join(RANGE_SEPARATOR) };
}

/**
 * Order pipeline: the orders in each state and the oldest paid order waiting are "now" (read live on every request,
 * never cached, no change); the median hours from paid to shipped follows the range and is cached like any period
 * figure, with the previous period's value. Permission is checked first.
 */
export async function getOrderPipeline(
  { db, cache = analyticsCache, now = () => new Date() }: { db: Db; cache?: AnalyticsCache; now?: () => Date },
  actor: AdminActor,
  rangeParam: unknown,
): Promise<OrderPipeline> {
  if (!actor.has("view-orders")) throw new DomainError(403, "Forbidden", "forbidden");
  const { resolved, common, cacheKey } = resolveModuleRange(ORDER_PIPELINE_KEY, rangeParam, now());
  const [median, counts, oldestPaid] = await Promise.all([
    cache.remember(cacheKey, analyticsTtl(resolved.includesToday), async () => {
      const [current, previous] = await withAnalyticsTimeout(db, (tx) => Promise.all([medianHoursToShip(tx, resolved.window), medianHoursToShip(tx, resolved.previous)]));
      return { current: current === null ? null : oneDecimal(current), previous: previous === null ? null : oneDecimal(previous) };
    }),
    withAnalyticsTimeout(db, (tx) => countOrdersByState(tx)),
    oldestPaidAwaitingSince(db),
  ]);
  return orderPipelineSchema.parse({
    ...common,
    statuses: ORDER_STATES.map((state) => ({ state, count: counts[state] })),
    oldestPaidAt: iso(oldestPaid),
    medianHoursToShip: median,
  });
}

/**
 * Payment health: payment completion (orders created in the range) and the bank-gateway success of orders
 * (attempts redirected in the range), each with the previous period's rate. A rate with no denominator is null.
 */
export async function getPaymentHealth(
  { db, cache = analyticsCache, now = () => new Date() }: { db: Db; cache?: AnalyticsCache; now?: () => Date },
  actor: AdminActor,
  rangeParam: unknown,
): Promise<PaymentHealth> {
  if (!actor.has("view-orders")) throw new DomainError(403, "Forbidden", "forbidden");
  const { resolved, common, cacheKey } = resolveModuleRange(PAYMENT_HEALTH_KEY, rangeParam, now());
  return cache.remember(cacheKey, analyticsTtl(resolved.includesToday), async () => {
    const [completion, previousCompletion, gateway, previousGateway] = await withAnalyticsTimeout(db, (tx) =>
      Promise.all([paymentCompletion(tx, resolved.window), paymentCompletion(tx, resolved.previous), gatewaySuccessOfOrders(tx, resolved.window), gatewaySuccessOfOrders(tx, resolved.previous)]),
    );
    return paymentHealthSchema.parse({
      ...common,
      completionRate: { current: rateOf(completion), previous: rateOf(previousCompletion) },
      gatewaySuccessRate: { current: rateOf(gateway), previous: rateOf(previousGateway) },
    });
  });
}

const forbidUnless = (actor: AdminActor, key: PermissionKey) => {
  if (!actor.has(key)) throw new DomainError(403, "Forbidden", "forbidden");
};
type ModuleDeps = { db: Db; cache?: AnalyticsCache; now?: () => Date };

/** Top perfumes: the 5 with the most bottles sold (paid minus reversed in the range), with their net Toman. */
export async function getTopPerfumes({ db, cache = analyticsCache, now = () => new Date() }: ModuleDeps, actor: AdminActor, rangeParam: unknown): Promise<TopPerfumes> {
  forbidUnless(actor, "view-orders");
  const { resolved, common, cacheKey } = resolveModuleRange(TOP_PERFUMES_KEY, rangeParam, now());
  return cache.remember(cacheKey, analyticsTtl(resolved.includesToday), async () => {
    const rows = await withAnalyticsTimeout(db, (tx) => topPerfumes(tx, resolved.window, 5));
    return topPerfumesSchema.parse({
      ...common,
      perfumes: rows.map((row) => ({ perfumeId: row.perfumeId, name: { fa: row.nameFa, en: row.nameEn }, archived: row.archived, bottles: row.bottles, netSalesToman: row.netSalesToman })),
    });
  });
}

/** Customers: new customers (first-ever paid order in the range) and the returning-customer rate, each with the previous period. */
export async function getCustomers({ db, cache = analyticsCache, now = () => new Date() }: ModuleDeps, actor: AdminActor, rangeParam: unknown): Promise<Customers> {
  forbidUnless(actor, "view-orders");
  const { resolved, common, cacheKey } = resolveModuleRange(CUSTOMERS_KEY, rangeParam, now());
  return cache.remember(cacheKey, analyticsTtl(resolved.includesToday), async () => {
    const [current, previous] = await withAnalyticsTimeout(db, (tx) => Promise.all([customerFigures(tx, resolved.window), customerFigures(tx, resolved.previous)]));
    const returning = (figures: typeof current) => rateOf({ numerator: figures.returningBuyers, denominator: figures.buyers });
    return customersSchema.parse({
      ...common,
      newCustomers: { current: current.newCustomers, previous: previous.newCustomers },
      returningRate: { current: returning(current), previous: returning(previous) },
    });
  });
}

/**
 * New accounts: accounts created in the range with the previous period's count and a daily sparkline, and the total
 * now (read live, never cached). The sparkline covers at least 7 days ending with the range's last day, so a one-day
 * range still draws a line.
 */
export async function getNewAccounts({ db, cache = analyticsCache, now = () => new Date() }: ModuleDeps, actor: AdminActor, rangeParam: unknown): Promise<NewAccounts> {
  forbidUnless(actor, "view-users");
  const { resolved, common, cacheKey } = resolveModuleRange(NEW_ACCOUNTS_KEY, rangeParam, now());
  const [period, total] = await Promise.all([
    cache.remember(cacheKey, analyticsTtl(resolved.includesToday), async () => {
      const last = dayNumber(resolved.lastDay);
      const first = Math.min(dayNumber(resolved.firstDay), last - 6);
      const [current, previous, byDay] = await withAnalyticsTimeout(db, (tx) =>
        Promise.all([countAccountsCreated(tx, resolved.window), countAccountsCreated(tx, resolved.previous), accountsCreatedByDay(tx, { from: startOfDay(first), to: resolved.window.to })]),
      );
      const counts = new Map(byDay.map((entry) => [entry.day, entry.count]));
      const sparkline = Array.from({ length: last - first + 1 }, (_, i) => ({ day: dayIso(first + i), count: counts.get(dayIso(first + i)) ?? 0 }));
      return { newAccounts: { current, previous }, sparkline };
    }),
    withAnalyticsTimeout(db, (tx) => countAccounts(tx)),
  ]);
  return newAccountsSchema.parse({ ...common, ...period, totalAccounts: total });
}

/** Cancellations: requests created in the range, the top reason, and the cancelled-after-payment rate (reversed ÷ paid orders). */
export async function getCancellations({ db, cache = analyticsCache, now = () => new Date() }: ModuleDeps, actor: AdminActor, rangeParam: unknown): Promise<Cancellations> {
  forbidUnless(actor, "review-cancellation-requests");
  const { resolved, common, cacheKey } = resolveModuleRange(CANCELLATIONS_KEY, rangeParam, now());
  return cache.remember(cacheKey, analyticsTtl(resolved.includesToday), async () => {
    const [requests, previousRequests, topReason, sales, previousSales] = await withAnalyticsTimeout(db, (tx) =>
      Promise.all([countCancellationRequests(tx, resolved.window), countCancellationRequests(tx, resolved.previous), topCancellationReason(tx, resolved.window), salesTotals(tx, resolved.window), salesTotals(tx, resolved.previous)]),
    );
    const rate = (totals: typeof sales) => rateOf({ numerator: totals.reversedOrders, denominator: totals.paidOrders });
    return cancellationsSchema.parse({
      ...common,
      requests: { current: requests, previous: previousRequests },
      topReason,
      cancelledAfterPaymentRate: { current: rate(sales), previous: rate(previousSales) },
    });
  });
}

/** Wallet: money owed and its held part are "now" (live, no change); top-ups and wallet spent follow the range. The flows are never added together. */
export async function getWalletModule({ db, cache = analyticsCache, now = () => new Date() }: ModuleDeps, actor: AdminActor, rangeParam: unknown): Promise<WalletModule> {
  forbidUnless(actor, "view-wallet-transactions");
  const { resolved, common, cacheKey } = resolveModuleRange(WALLET_KEY, rangeParam, now());
  const [flows, owed] = await Promise.all([
    cache.remember(cacheKey, analyticsTtl(resolved.includesToday), async () => {
      const [current, previous] = await withAnalyticsTimeout(db, (tx) => Promise.all([walletFlows(tx, resolved.window), walletFlows(tx, resolved.previous)]));
      return { topUps: { current: current.topUpsToman, previous: previous.topUpsToman }, spent: { current: current.spentToman, previous: previous.spentToman } };
    }),
    withAnalyticsTimeout(db, (tx) => walletOwed(tx)),
  ]);
  return walletModuleSchema.parse({ ...common, ...flows, owedToman: owed.owedToman, heldToman: owed.heldToman });
}

/** Discounts & promotions: discount given and promotion savings of orders paid in the range, and the 3 codes with the most paid redemptions. */
export async function getDiscountsPromotions({ db, cache = analyticsCache, now = () => new Date() }: ModuleDeps, actor: AdminActor, rangeParam: unknown): Promise<DiscountsPromotions> {
  forbidUnless(actor, "manage-discounts");
  const { resolved, common, cacheKey } = resolveModuleRange(DISCOUNTS_PROMOTIONS_KEY, rangeParam, now());
  return cache.remember(cacheKey, analyticsTtl(resolved.includesToday), async () => {
    const [current, previous, topCodes] = await withAnalyticsTimeout(db, (tx) => Promise.all([discountTotals(tx, resolved.window), discountTotals(tx, resolved.previous), topDiscountCodes(tx, resolved.window, 3)]));
    return discountsPromotionsSchema.parse({
      ...common,
      discountGiven: { current: current.discountGivenToman, previous: previous.discountGivenToman },
      promotionSavings: { current: current.promotionSavingsToman, previous: previous.promotionSavingsToman },
      topCodes,
    });
  });
}

/** Reviews: the average ranking of reviews verified in the range with its count, and the latest 5 low rankings (1–2) among them. */
export async function getReviewsModule({ db, cache = analyticsCache, now = () => new Date() }: ModuleDeps, actor: AdminActor, rangeParam: unknown): Promise<ReviewsModule> {
  forbidUnless(actor, "moderate-reviews");
  const { resolved, common, cacheKey } = resolveModuleRange(REVIEWS_KEY, rangeParam, now());
  return cache.remember(cacheKey, analyticsTtl(resolved.includesToday), async () => {
    const [average, low] = await withAnalyticsTimeout(db, (tx) => Promise.all([reviewAverage(tx, resolved.window), latestLowReviews(tx, resolved.window, 5)]));
    return reviewsModuleSchema.parse({
      ...common,
      average: average.average === null ? null : oneDecimal(average.average),
      count: average.count,
      lowRankings: low.map((review) => ({ id: review.id, ranking: review.ranking, perfumeId: review.perfumeId, perfumeName: { fa: review.perfumeNameFa, en: review.perfumeNameEn }, verifiedAt: review.verifiedAt.toISOString() })),
    });
  });
}

/**
 * Saves one module's range at once (`PUT /api/v1/admin/account/dashboard/ranges/:moduleKey`). `404` for a module
 * key that does not exist, `403` for one the admin may not see, `422 invalid_range` for a range the module does
 * not offer (Needs attention offers none). Only the caller's own row changes, and never its arrangement version.
 */
export async function saveModuleRange({ db }: { db: Db }, actor: AdminActor, moduleKey: string, range: unknown): Promise<{ range: ModuleRangeKey }> {
  const definition = dashboardModule(moduleKey);
  if (!definition) throw new DomainError(404, "Not Found", "not_found");
  if (!isModuleVisible(definition.key, actor.has)) throw new DomainError(403, "Forbidden", "forbidden");
  if (!isRange(range) || !(definition.ranges as readonly string[]).includes(range)) throw new DomainError(422, "Unprocessable Entity", "invalid_range");
  await upsertRange(db, actor.userId, definition.key, range);
  return { range };
}

/** Saves the Chart style at once (last write wins). Only a known style is accepted; anything else is 422. */
export async function saveChartStyle({ db }: { db: Db }, actor: AdminActor, chartStyle: unknown): Promise<{ chartStyle: ChartStyle }> {
  if (typeof chartStyle !== "string" || !isStyle(chartStyle)) throw new DomainError(422, "Unprocessable Entity", "invalid_chart_style");
  await upsertChartStyle(db, actor.userId, chartStyle);
  return { chartStyle };
}

/** The version a Save loaded with: an ISO string, or null when the admin never saved an arrangement. */
function parseVersion(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  const date = typeof value === "string" ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime()) || date.toISOString() !== value) throw new DomainError(422, "Unprocessable Entity", "invalid_layout");
  return date;
}

/**
 * Saves the Customize draft (`PUT .../arrangement`). The submitted visible modules are checked strictly (422
 * `invalid_layout`), the modules the admin cannot see are re-attached after them in their stored order, and the
 * write succeeds only when `expectedUpdatedAt` is the stored version (409 `stale_layout` otherwise). Ranges and the
 * Chart style are untouched. Returns the admin's Dashboard as it now reads.
 */
export async function saveDashboardArrangement({ db }: { db: Db }, actor: AdminActor, body: { modules?: unknown; expectedUpdatedAt?: unknown }): Promise<DashboardPreferences> {
  const expected = parseVersion(body.expectedUpdatedAt);
  const checked = validateArrangement(body.modules, actor.has);
  if (!checked.ok) throw new DomainError(422, "Unprocessable Entity", "invalid_layout");
  const row = await findPreferences(db, actor.userId);
  const stored = row?.arrangement ? repairLayout(row.arrangement) : [];
  const modules = mergeHiddenEntries(checked.entries, stored, actor.has);
  if (!(await saveArrangement(db, actor.userId, { version: 1, modules }, expected))) throw new DomainError(409, "Conflict", "stale_layout");
  return getDashboard({ db }, actor);
}

/** Saves a Reset draft that was left unchanged (`DELETE .../arrangement`): the arrangement becomes null, the computed default. */
export async function resetDashboardArrangement({ db }: { db: Db }, actor: AdminActor, expectedUpdatedAt: unknown): Promise<DashboardPreferences> {
  const expected = parseVersion(expectedUpdatedAt);
  if (!(await saveArrangement(db, actor.userId, null, expected))) throw new DomainError(409, "Conflict", "stale_layout");
  return getDashboard({ db }, actor);
}
