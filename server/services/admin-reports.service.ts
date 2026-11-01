import type { Db } from "../database/types";
import { RANGE_PRESET_KEYS, REPORT_ANALYTICS_PERMISSION, REPORT_PERMISSIONS, isReportKey, type RangePresetKey, type ReportKey } from "../../shared/constants/analytics";
import { PROVINCE_KEYS } from "../../shared/constants/provinces";
import { dayIso, dayNumber, resolveCustomRange, resolveRange, tehranDay, type ResolvedRange } from "../../shared/utils/business-calendar";
import { bucketsOf, BUCKET_SIZES, type BucketSize } from "../../shared/utils/chart-buckets";
import { customRangeError, effectiveBucket } from "../../shared/utils/report-query";
import { salesReportSchema, type SalesReport } from "../../shared/schemas/admin-analytics";
import { salesBySize, salesByBrand, salesByProvince, salesSplit } from "../repositories/admin-sales-report.repository";
import { salesByDay } from "../repositories/admin-sales-trend.repository";
import { salesTotals } from "../repositories/admin-sales.repository";
import { analyticsCache, analyticsTtl, type AnalyticsCache } from "../utils/analytics-cache";
import { DomainError } from "../utils/domain-errors";
import type { AdminActor } from "./authorization";
import { withAnalyticsTimeout } from "./admin-dashboard.service";

// The Reports API (`.specs/admin-analytics/spec.md` "Reports permissions", "API contract"). Permission is checked
// before the cache is read; the cache key carries the resolved window and bucket size, so admins share entries.

export interface ReportDeps {
  db: Db;
  cache?: AnalyticsCache;
  now?: () => Date;
}

const first = (value: unknown): string | undefined => {
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : undefined;
};

/** The range and bucket of a request: a preset (unknown values fall back to Last 30 days) or a custom range (422 when invalid). */
export function resolveReportRange(query: Record<string, unknown>, now: Date): { resolved: ResolvedRange; size: BucketSize; days: number } {
  const from = first(query.from);
  const to = first(query.to);
  let resolved: ResolvedRange;
  if (from !== undefined || to !== undefined) {
    const valid = from && to && /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && dayIso(dayNumber(from)) === from && dayIso(dayNumber(to)) === to;
    if (!valid || customRangeError(from, to, now) !== null) throw new DomainError(422, "Unprocessable Entity", "invalid_range");
    resolved = resolveCustomRange(from, to, now)!;
  } else {
    const key = RANGE_PRESET_KEYS.find((candidate): candidate is RangePresetKey => candidate === first(query.range)) ?? "last-30-days";
    resolved = resolveRange(key, now);
  }
  const days = dayNumber(resolved.lastDay) - dayNumber(resolved.firstDay) + 1;
  const by = BUCKET_SIZES.find((candidate) => candidate === first(query.by)) ?? null;
  return { resolved, size: effectiveBucket(by, days), days };
}

const splitOf = (part: { merchandiseToman: number; deliveryToman: number; giftWrapToman: number }) => ({
  merchandise: part.merchandiseToman,
  delivery: part.deliveryToman,
  giftWrap: part.giftWrapToman,
  total: part.merchandiseToman + part.deliveryToman + part.giftWrapToman,
});

/** The buckets of a period with each bucket's net sales and paid orders taken from the per-day rows. */
function bucketTotals(firstDay: string, lastDay: string, size: BucketSize, today: string, days: { day: string; paidAmountToman: number; paidOrders: number; reversalsToman: number }[]) {
  return bucketsOf(firstDay, lastDay, size, today).map((bucket) => {
    let netSales = 0;
    let paidOrders = 0;
    for (const day of days) {
      if (day.day < bucket.from || day.day > bucket.to) continue;
      netSales += day.paidAmountToman - day.reversalsToman;
      paidOrders += day.paidOrders;
    }
    return { ...bucket, netSales, paidOrders };
  });
}

/** Sales report: 4 figures with the previous period, Net sales per bucket for both periods, and the breakdowns. */
export async function getSalesReport({ db, cache = analyticsCache, now = () => new Date() }: ReportDeps, actor: AdminActor, query: Record<string, unknown>): Promise<SalesReport> {
  if (!actor.has(REPORT_ANALYTICS_PERMISSION) || !actor.has(REPORT_PERMISSIONS.sales)) throw new DomainError(403, "Forbidden", "forbidden");
  const clock = now();
  const { resolved, size } = resolveReportRange(query, clock);
  const cacheKey = ["sales-report", resolved.key, resolved.window.from.toISOString(), resolved.lastDay, size].join("|");
  return cache.remember(cacheKey, analyticsTtl(resolved.includesToday), async () => {
    const [current, previous, days, previousDays, split, sizes, brands, provinces] = await withAnalyticsTimeout(db, (tx) =>
      Promise.all([
        salesTotals(tx, resolved.window),
        salesTotals(tx, resolved.previous),
        salesByDay(tx, resolved.window),
        salesByDay(tx, resolved.previous),
        salesSplit(tx, resolved.window),
        salesBySize(tx, resolved.window),
        salesByBrand(tx, resolved.window),
        salesByProvince(tx, resolved.window),
      ]),
    );
    const today = dayIso(tehranDay(clock));
    const previousFirst = dayIso(tehranDay(resolved.previous.from));
    const previousLast = dayIso(tehranDay(new Date(Math.max(resolved.previous.from.getTime(), resolved.previous.to.getTime() - 1))));
    const average = (paid: number, orders: number) => (orders > 0 ? Math.round(paid / orders) : null);
    const paid = splitOf(split.paid);
    const reversals = splitOf(split.reversals);
    const sold = new Set(provinces.map((row) => row.key));
    return salesReportSchema.parse({
      report: "sales",
      range: resolved.key,
      period: { from: resolved.firstDay, to: resolved.lastDay },
      previousPeriod: { from: previousFirst, to: previousLast },
      includesToday: resolved.includesToday,
      bucketSize: size,
      figures: {
        netSales: { current: current.paidAmountToman - current.reversalsToman, previous: previous.paidAmountToman - previous.reversalsToman },
        paidOrders: { current: current.paidOrders, previous: previous.paidOrders },
        averageOrderValue: { current: average(current.paidAmountToman, current.paidOrders), previous: average(previous.paidAmountToman, previous.paidOrders) },
        reversedOrders: { current: current.reversedOrders, previous: previous.reversedOrders },
      },
      buckets: bucketTotals(resolved.firstDay, resolved.lastDay, size, today, days),
      previousBuckets: bucketTotals(previousFirst, previousLast, size, "9999-12-31", previousDays).map((bucket) => ({ ...bucket, partial: false })),
      split: {
        paid,
        reversals,
        net: { merchandise: paid.merchandise - reversals.merchandise, delivery: paid.delivery - reversals.delivery, giftWrap: paid.giftWrap - reversals.giftWrap, total: paid.total - reversals.total },
      },
      sizes,
      brands,
      provinces: { sold: provinces.filter((row) => (PROVINCE_KEYS as readonly string[]).includes(row.key)), noSales: PROVINCE_KEYS.filter((key) => !sold.has(key)) },
    });
  });
}

/** Dispatches a report by key: 404 for an unknown key, 403 without `view-analytics` or the report's own key. */
export async function getReport(deps: ReportDeps, actor: AdminActor, reportKey: string | undefined, query: Record<string, unknown>) {
  if (!isReportKey(reportKey)) throw new DomainError(404, "Not Found", "not_found");
  const key: ReportKey = reportKey;
  switch (key) {
    case "sales":
      return getSalesReport(deps, actor, query);
  }
}
