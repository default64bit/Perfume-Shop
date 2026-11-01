import { STRIP_PERMISSIONS, isStripKey, type StripKey } from "../../shared/constants/analytics";
import type { PermissionKey } from "../../shared/constants/permissions";
import { stripSchema, type Strip, type StripFigure } from "../../shared/schemas/admin-analytics";
import { dayIso, dayNumber, resolveRange, startOfDay, tehranDay } from "../../shared/utils/business-calendar";
import { accountsCreatedByDay, accountTotals, countAccountsCreated } from "../repositories/admin-customer-analytics.repository";
import { countOrdersByState, medianHoursToShip } from "../repositories/admin-fulfilment.repository";
import { salesTotals } from "../repositories/admin-sales.repository";
import { bottlesByDay, bottleTotals, perfumeCounts, perfumesWithNoSales } from "../repositories/admin-products-report.repository";
import { countLowReviews, countCancellationRequests, reviewAverage, topCancellationReason } from "../repositories/admin-shop-analytics.repository";
import { discountPeriod } from "../repositories/admin-discounts-report.repository";
import { walletFlowTotals } from "../repositories/admin-wallet-report.repository";
import { walletTotals } from "../repositories/admin-wallets.repository";
import { manualReturns } from "../repositories/admin-payments-report.repository";
import { countPendingReviews, oldestPendingReviewSince } from "../repositories/admin-reviews.repository";
import { countPending as countPendingRequests, oldestPendingSince as oldestPendingRequestSince } from "../repositories/cancellation-requests.repository";
import { countNeedsReview, oldestNeedsReviewSince } from "../repositories/reconciliation-cases.repository";
import { codeFigures, findDiscountCodeWindow, findPromotionStart, isUuid, perfumeExists, perfumeFavorites, perfumeNetSales, promotionFigures } from "../repositories/admin-strip-records.repository";
import { analyticsCache, analyticsTtl } from "../utils/analytics-cache";
import { DomainError } from "../utils/domain-errors";
import { withAnalyticsTimeout } from "./admin-dashboard.service";
import { oneDecimal, ratio, type ReportDeps } from "./admin-report-support";
import type { AdminActor } from "./authorization";

// Analytics strips on admin pages (`.specs/admin-analytics/spec.md` "Analytics strips on admin pages"). A strip needs only its page's
// permission, never `view-analytics`; a figure that draws on other data would also need that data's key and is left out without it
// (Products, Product edit and Wallets have one). Permission is checked before the cache is read. Figures dated "now" are read live on every
// request and never cached; the rest are cached like any period figure and share one entry between admins.

const RANGE_SEPARATOR = "|";
type Deps = Required<ReportDeps>;
type Has = (key: PermissionKey) => boolean;
const iso = (date: Date | null) => (date ? date.toISOString() : null);
/** The 30 days a strip figure covers, its cache key part and the daily sparkline of a per-day count. */
const thirtyKey = (name: string, clock: Date, extra = "") => [name, extra, dayIso(tehranDay(clock)), resolveRange("last-30-days", clock).window.from.toISOString()].join(RANGE_SEPARATOR);
const sparklineOf = (thirty: ReturnType<typeof resolveRange>, byDay: { day: string; value: number }[]) => {
  const counts = new Map(byDay.map((entry) => [entry.day, entry.value]));
  const first = dayNumber(thirty.firstDay);
  return Array.from({ length: dayNumber(thirty.lastDay) - first + 1 }, (_, i) => Math.max(0, counts.get(dayIso(first + i)) ?? 0));
};

/** Orders: today's Net sales and Paid orders against yesterday at the same time, the Paid orders waiting now, and the median hours paid → shipped over 30 days. */
async function ordersStrip({ db, cache, now }: Deps): Promise<StripFigure[]> {
  const clock = now();
  const today = tehranDay(clock);
  const start = startOfDay(today);
  // Yesterday's window ends as far into its day as today's has gone, so the two compare like for like.
  const yesterdayStart = startOfDay(today - 1);
  const yesterday = { from: yesterdayStart, to: new Date(Math.min(start.getTime(), yesterdayStart.getTime() + (clock.getTime() - start.getTime()))) };
  const thirty = resolveRange("last-30-days", clock);
  const key = ["strip-orders", dayIso(today), thirty.window.from.toISOString()].join(RANGE_SEPARATOR);
  const period = await cache.remember(key, analyticsTtl(true), () =>
    withAnalyticsTimeout(db, async (tx) => {
      const [current, previous, median, previousMedian] = await Promise.all([
        salesTotals(tx, { from: start, to: clock }),
        salesTotals(tx, yesterday),
        medianHoursToShip(tx, thirty.window),
        medianHoursToShip(tx, thirty.previous),
      ]);
      return {
        netSales: { current: current.paidAmountToman - current.reversalsToman, previous: previous.paidAmountToman - previous.reversalsToman },
        paidOrders: { current: current.paidOrders, previous: previous.paidOrders },
        median: { current: median === null ? null : oneDecimal(median), previous: previousMedian === null ? null : oneDecimal(previousMedian) },
      };
    }),
  );
  const counts = await withAnalyticsTimeout(db, (tx) => countOrdersByState(tx));
  return [
    { key: "netSales", kind: "money", window: "today", value: period.netSales.current, previous: period.netSales.previous },
    { key: "paidOrders", kind: "count", window: "today", value: period.paidOrders.current, previous: period.paidOrders.previous },
    { key: "awaitingProcessing", kind: "count", window: "now", value: counts.paid, previous: null },
    { key: "medianHoursToShip", kind: "hours", window: "last-30-days", value: period.median.current, previous: period.median.previous },
  ];
}

/** Users: accounts created in the last 30 days (with a daily sparkline and the change from the 30 days before), then every account, the disabled ones and the admins now. */
async function usersStrip({ db, cache, now }: Deps): Promise<StripFigure[]> {
  const clock = now();
  const thirty = resolveRange("last-30-days", clock);
  const key = ["strip-users", dayIso(tehranDay(clock)), thirty.window.from.toISOString()].join(RANGE_SEPARATOR);
  const [period, totals] = await Promise.all([
    cache.remember(key, analyticsTtl(true), () =>
      withAnalyticsTimeout(db, async (tx) => {
        const [current, previous, byDay] = await Promise.all([countAccountsCreated(tx, thirty.window), countAccountsCreated(tx, thirty.previous), accountsCreatedByDay(tx, thirty.window)]);
        const counts = new Map(byDay.map((entry) => [entry.day, entry.count]));
        const first = dayNumber(thirty.firstDay);
        const sparkline = Array.from({ length: dayNumber(thirty.lastDay) - first + 1 }, (_, i) => counts.get(dayIso(first + i)) ?? 0);
        return { current, previous, sparkline };
      }),
    ),
    withAnalyticsTimeout(db, (tx) => accountTotals(tx)),
  ]);
  return [
    { key: "newAccounts", kind: "count", window: "last-30-days", value: period.current, previous: period.previous, sparkline: period.sparkline },
    { key: "totalAccounts", kind: "count", window: "now", value: totals.all, previous: null },
    { key: "disabledAccounts", kind: "count", window: "now", value: totals.disabled, previous: null },
    { key: "admins", kind: "count", window: "now", value: totals.admins, previous: null },
  ];
}

/** Products list: the perfumes by status now and, with `view-orders`, the published ones with no sale in 90 days. */
async function productsStrip({ db, now }: Deps, has: Has): Promise<StripFigure[]> {
  const clock = now();
  const [counts, noSales] = await withAnalyticsTimeout(db, (tx) => Promise.all([perfumeCounts(tx), has("view-orders") ? perfumesWithNoSales(tx, clock, 1) : Promise.resolve(null)]));
  const figures: StripFigure[] = [
    { key: "published", kind: "count", window: "now", value: counts.published, previous: null },
    { key: "draft", kind: "count", window: "now", value: counts.draft, previous: null },
    { key: "unavailable", kind: "count", window: "now", value: counts.unavailable, previous: null },
  ];
  if (noSales) figures.push({ key: "noSales", kind: "count", window: "last-90-days", value: noSales.total, previous: null });
  return figures;
}

/** Product edit: bottles sold (with a daily sparkline) and net sales over 30 days (both need `view-orders`), favorites now and the average ranking, all time. */
async function productStrip({ db, cache, now }: Deps, has: Has, id: string): Promise<StripFigure[]> {
  const clock = now();
  const thirty = resolveRange("last-30-days", clock);
  const [exists, live] = await withAnalyticsTimeout(db, (tx) =>
    Promise.all([perfumeExists(tx, id), Promise.all([perfumeFavorites(tx, id), reviewAverage(tx, { from: new Date(0), to: new Date(clock.getTime() + 1) }, id)])]),
  );
  if (!exists) throw new DomainError(404, "Not Found", "not_found");
  const [favorites, ranking] = live;
  const figures: StripFigure[] = [];
  if (has("view-orders")) {
    const period = await cache.remember(thirtyKey("strip-product", clock, id), analyticsTtl(true), () =>
      withAnalyticsTimeout(db, async (tx) => {
        const [current, previous, byDay, sales, previousSales] = await Promise.all([
          bottleTotals(tx, thirty.window, id),
          bottleTotals(tx, thirty.previous, id),
          bottlesByDay(tx, thirty.window, id),
          perfumeNetSales(tx, id, thirty.window),
          perfumeNetSales(tx, id, thirty.previous),
        ]);
        return { bottles: current.bottles, previousBottles: previous.bottles, sparkline: sparklineOf(thirty, byDay.map((row) => ({ day: row.day, value: row.bottles }))), sales, previousSales };
      }),
    );
    figures.push(
      { key: "bottlesSold", kind: "count", window: "last-30-days", value: period.bottles, previous: period.previousBottles, sparkline: period.sparkline },
      { key: "netSales", kind: "money", window: "last-30-days", value: period.sales, previous: period.previousSales },
    );
  }
  figures.push(
    { key: "favorites", kind: "count", window: "now", value: favorites, previous: null },
    { key: "averageRanking", kind: "ranking", window: "all-time", value: ranking.average === null ? null : oneDecimal(ranking.average), previous: null, count: ranking.count },
  );
  return figures;
}

/** Reviews: the pending queue with its oldest age (now), the average ranking with its count (all time) and the 1–2 rankings of 30 days. */
async function reviewsStrip({ db, cache, now }: Deps): Promise<StripFigure[]> {
  const clock = now();
  const thirty = resolveRange("last-30-days", clock);
  const [pending, oldest, ranking, low] = await Promise.all([
    withAnalyticsTimeout(db, (tx) => countPendingReviews(tx)),
    withAnalyticsTimeout(db, (tx) => oldestPendingReviewSince(tx)),
    withAnalyticsTimeout(db, (tx) => reviewAverage(tx, { from: new Date(0), to: new Date(clock.getTime() + 1) })),
    cache.remember(thirtyKey("strip-reviews", clock), analyticsTtl(true), () => withAnalyticsTimeout(db, async (tx) => ({ current: await countLowReviews(tx, thirty.window), previous: await countLowReviews(tx, thirty.previous) }))),
  ]);
  return [
    { key: "pending", kind: "count", window: "now", value: pending, previous: null, oldestAt: iso(oldest) },
    { key: "averageRanking", kind: "ranking", window: "all-time", value: ranking.average === null ? null : oneDecimal(ranking.average), previous: null, count: ranking.count },
    { key: "lowRankings", kind: "count", window: "last-30-days", value: low.current, previous: low.previous },
  ];
}

/** Cancellation requests: the pending queue with its oldest age (now), then requests, the most chosen reason and the cancelled-after-payment rate over 30 days. */
async function cancellationRequestsStrip({ db, cache, now }: Deps): Promise<StripFigure[]> {
  const clock = now();
  const thirty = resolveRange("last-30-days", clock);
  const [queue, period] = await Promise.all([
    withAnalyticsTimeout(db, async (tx) => ({ pending: await countPendingRequests(tx), oldest: await oldestPendingRequestSince(tx) })),
    cache.remember(thirtyKey("strip-cancellation-requests", clock), analyticsTtl(true), () =>
      withAnalyticsTimeout(db, async (tx) => {
        const [requests, previousRequests, top, sales, previousSales] = await Promise.all([
          countCancellationRequests(tx, thirty.window),
          countCancellationRequests(tx, thirty.previous),
          topCancellationReason(tx, thirty.window),
          salesTotals(tx, thirty.window),
          salesTotals(tx, thirty.previous),
        ]);
        return { requests, previousRequests, top: top?.reason ?? null, rate: ratio(sales.reversedOrders, sales.paidOrders), previousRate: ratio(previousSales.reversedOrders, previousSales.paidOrders) };
      }),
    ),
  ]);
  return [
    { key: "pending", kind: "count", window: "now", value: queue.pending, previous: null, oldestAt: iso(queue.oldest) },
    { key: "requests", kind: "count", window: "last-30-days", value: period.requests, previous: period.previousRequests },
    { key: "topReason", kind: "reason", window: "last-30-days", value: null, previous: null, text: period.top },
    { key: "cancelledAfterPayment", kind: "percent", window: "last-30-days", value: period.rate, previous: period.previousRate },
  ];
}

/** Payment reconciliation: the cases that need review with the oldest age (now), then the manual returns of 30 days as a count and as Toman. */
async function paymentReconciliationStrip({ db, cache, now }: Deps): Promise<StripFigure[]> {
  const clock = now();
  const thirty = resolveRange("last-30-days", clock);
  const [queue, returns] = await Promise.all([
    withAnalyticsTimeout(db, async (tx) => ({ needsReview: await countNeedsReview(tx), oldest: await oldestNeedsReviewSince(tx) })),
    cache.remember(thirtyKey("strip-payment-reconciliation", clock), analyticsTtl(true), () =>
      withAnalyticsTimeout(db, async (tx) => ({ current: await manualReturns(tx, thirty.window), previous: await manualReturns(tx, thirty.previous) })),
    ),
  ]);
  return [
    { key: "needsReview", kind: "count", window: "now", value: queue.needsReview, previous: null, oldestAt: iso(queue.oldest) },
    { key: "manualReturnsCount", kind: "count", window: "last-30-days", value: returns.current.count, previous: returns.previous.count },
    { key: "manualReturnsToman", kind: "money", window: "last-30-days", value: returns.current.toman, previous: returns.previous.toman },
  ];
}

/** Wallets: the total balance and the total on hold now, then (with `view-wallet-transactions`) the top-ups and the wallet spent on orders over 30 days. */
async function walletsStrip({ db, cache, now }: Deps, has: Has): Promise<StripFigure[]> {
  const clock = now();
  const thirty = resolveRange("last-30-days", clock);
  const totals = await withAnalyticsTimeout(db, (tx) => walletTotals(tx));
  const figures: StripFigure[] = [
    { key: "totalBalance", kind: "money", window: "now", value: totals.postedToman, previous: null },
    { key: "totalOnHold", kind: "money", window: "now", value: totals.heldToman, previous: null },
  ];
  if (has("view-wallet-transactions")) {
    const flows = await cache.remember(thirtyKey("strip-wallets", clock), analyticsTtl(true), () =>
      withAnalyticsTimeout(db, async (tx) => ({ current: await walletFlowTotals(tx, thirty.window), previous: await walletFlowTotals(tx, thirty.previous) })),
    );
    figures.push(
      { key: "topUps", kind: "money", window: "last-30-days", value: flows.current.topUpsToman, previous: flows.previous.topUpsToman },
      { key: "spent", kind: "money", window: "last-30-days", value: flows.current.spentToman, previous: flows.previous.spentToman },
    );
  }
  return figures;
}

/** Discounts list: the discount given, the share of paid orders that used a code and the promotion savings over 30 days. */
async function discountsStrip({ db, cache, now }: Deps): Promise<StripFigure[]> {
  const clock = now();
  const thirty = resolveRange("last-30-days", clock);
  const period = await cache.remember(thirtyKey("strip-discounts", clock), analyticsTtl(true), () =>
    withAnalyticsTimeout(db, async (tx) => ({ current: await discountPeriod(tx, thirty.window), previous: await discountPeriod(tx, thirty.previous) })),
  );
  return [
    { key: "discountGiven", kind: "money", window: "last-30-days", value: period.current.discountGivenToman, previous: period.previous.discountGivenToman },
    { key: "ordersWithCode", kind: "percent", window: "last-30-days", value: ratio(period.current.ordersWithCode, period.current.paidOrders), previous: ratio(period.previous.ordersWithCode, period.previous.paidOrders) },
    { key: "promotionSavings", kind: "money", window: "last-30-days", value: period.current.promotionSavingsToman, previous: period.previous.promotionSavingsToman },
  ];
}

/** Discount code page: paid redemptions, the sales with the code and the discount given, from the moment the code was created. */
async function discountStrip({ db, cache, now }: Deps, id: string): Promise<StripFigure[]> {
  const clock = now();
  const record = await withAnalyticsTimeout(db, (tx) => findDiscountCodeWindow(tx, id));
  if (!record) throw new DomainError(404, "Not Found", "not_found");
  const window = { from: record.createdAt, to: new Date(clock.getTime() + 1) };
  const figures = await cache.remember(thirtyKey("strip-discount", clock, id), analyticsTtl(true), () => withAnalyticsTimeout(db, (tx) => codeFigures(tx, record.code, window)));
  return [
    { key: "redemptions", kind: "count", window: "since-created", value: figures.redemptions, previous: null },
    { key: "sales", kind: "money", window: "since-created", value: figures.salesToman, previous: null },
    { key: "discountGiven", kind: "money", window: "since-created", value: figures.discountToman, previous: null },
  ];
}

/** Promotion page: the bottles sold under it, their line revenue and the savings given, from the moment it started. */
async function promotionStrip({ db, cache, now }: Deps, id: string): Promise<StripFigure[]> {
  const clock = now();
  const record = await withAnalyticsTimeout(db, (tx) => findPromotionStart(tx, id));
  if (!record) throw new DomainError(404, "Not Found", "not_found");
  const window = { from: record.startsAt, to: new Date(clock.getTime() + 1) };
  const figures = await cache.remember(thirtyKey("strip-promotion", clock, id), analyticsTtl(true), () => withAnalyticsTimeout(db, (tx) => promotionFigures(tx, id, window)));
  return [
    { key: "bottles", kind: "count", window: "since-started", value: figures.bottles, previous: null },
    { key: "revenue", kind: "money", window: "since-started", value: figures.revenueToman, previous: null },
    { key: "savings", kind: "money", window: "since-started", value: figures.savingsToman, previous: null },
  ];
}

const first = (value: unknown) => (Array.isArray(value) ? value[0] : value);

/**
 * One page strip. `404 not_found` for an unknown key (or an unknown `id` for a record's strip), `403` without the page's permission
 * (checked before the cache), `503 analytics_timeout` when a query runs over 5 s. A figure that needs another data key is left out without it.
 */
export async function getStrip({ db, cache = analyticsCache, now = () => new Date() }: ReportDeps, actor: AdminActor, stripKey: unknown, query: Record<string, unknown> = {}): Promise<Strip> {
  if (!isStripKey(stripKey)) throw new DomainError(404, "Not Found", "not_found");
  if (!actor.has(STRIP_PERMISSIONS[stripKey])) throw new DomainError(403, "Forbidden", "forbidden");
  const deps = { db, cache, now };
  const id = first(query.id);
  const recordId = (): string => {
    if (!isUuid(id)) throw new DomainError(404, "Not Found", "not_found");
    return id;
  };
  const builders: Record<StripKey, () => Promise<StripFigure[]>> = {
    orders: () => ordersStrip(deps),
    users: () => usersStrip(deps),
    products: () => productsStrip(deps, actor.has),
    product: () => productStrip(deps, actor.has, recordId()),
    reviews: () => reviewsStrip(deps),
    "cancellation-requests": () => cancellationRequestsStrip(deps),
    "payment-reconciliation": () => paymentReconciliationStrip(deps),
    wallets: () => walletsStrip(deps, actor.has),
    discounts: () => discountsStrip(deps),
    discount: () => discountStrip(deps, recordId()),
    promotion: () => promotionStrip(deps, recordId()),
  };
  return stripSchema.parse({ strip: stripKey, figures: await builders[stripKey]() });
}
