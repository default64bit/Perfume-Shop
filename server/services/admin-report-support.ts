import type { z } from "zod";
import type { Db } from "../database/types";
import { RANGE_PRESET_KEYS, REPORT_ANALYTICS_PERMISSION, REPORT_PERMISSIONS, type RangePresetKey, type ReportKey } from "../../shared/constants/analytics";
import { dayIso, dayNumber, resolveCustomRange, resolveRange, tehranDay, type ResolvedRange } from "../../shared/utils/business-calendar";
import { bucketsOf, BUCKET_SIZES, type BucketSize } from "../../shared/utils/chart-buckets";
import { customRangeError, effectiveBucket } from "../../shared/utils/report-query";
import type { ReportChart } from "../../shared/schemas/admin-analytics";
import { analyticsCache, analyticsTtl, type AnalyticsCache } from "../utils/analytics-cache";
import { DomainError } from "../utils/domain-errors";
import type { AdminActor } from "./authorization";
import { withAnalyticsTimeout } from "./admin-dashboard.service";

// Shared by every report (`.specs/admin-analytics/spec.md` "Reports permissions", "API contract"): the range and bucket of a
// request, the per-bucket folding of daily rows, and the permission / cache / timeout wrapper. Permission is checked before the
// cache is read; the cache key carries the resolved window and bucket size, so admins share entries. Figures that are "now"
// are read live on every request and never cached.

export interface ReportDeps {
  db: Db;
  cache?: AnalyticsCache;
  now?: () => Date;
}
/** What a report reads through: the analytics handle that `withAnalyticsTimeout` hands out. */
export type ReportTx = Db;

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

export const oneDecimal = (value: number) => Math.round(value * 10) / 10;
/** A percentage with one decimal, or null when there is nothing to measure. */
export const ratio = (numerator: number, denominator: number): number | null => (denominator > 0 ? oneDecimal((numerator / denominator) * 100) : null);

export interface ReportContext {
  tx: ReportTx;
  resolved: ResolvedRange;
  size: BucketSize;
  clock: Date;
  today: string;
  previousFirst: string;
  previousLast: string;
}

export interface DayRow {
  day: string;
  v: number[];
}

/** Sums the daily rows into the buckets of a period; a bucket's vector has `width` entries. */
function fold(firstDay: string, lastDay: string, size: BucketSize, today: string, rows: DayRow[], width: number) {
  const buckets = bucketsOf(firstDay, lastDay, size, today);
  const sums = buckets.map(() => new Array<number>(width).fill(0));
  for (const row of rows) {
    const index = buckets.findIndex((bucket) => row.day >= bucket.from && row.day <= bucket.to);
    const target = index >= 0 ? sums[index] : undefined;
    if (target) row.v.forEach((value, k) => (target[k] = (target[k] ?? 0) + value));
  }
  return { buckets: buckets.map((bucket) => ({ from: bucket.from, to: bucket.to, partial: bucket.partial })), sums };
}

export interface SeriesDef {
  key: string;
  kind: "bar" | "line";
  format: "money" | "count" | "percent";
  /** The plotted value of a bucket's summed vector. */
  value: (sum: number[]) => number | null;
  /** False draws no previous-period series. */
  compare?: boolean;
}

/** A chart of the period's buckets and, per series, the previous period's values aligned by position. */
export function chartOf(ctx: ReportContext, rows: DayRow[], previousRows: DayRow[], width: number, defs: SeriesDef[]): ReportChart {
  const current = fold(ctx.resolved.firstDay, ctx.resolved.lastDay, ctx.size, ctx.today, rows, width);
  const previous = fold(ctx.previousFirst, ctx.previousLast, ctx.size, "9999-12-31", previousRows, width);
  return {
    buckets: current.buckets,
    series: defs.map((def) => ({ key: def.key, kind: def.kind, format: def.format, values: current.sums.map(def.value), previous: def.compare === false ? null : previous.sums.map(def.value) })),
  };
}

/** Sums the vectors of rows into one vector (the period's total). */
export const totalOf = (rows: DayRow[], width: number): number[] => rows.reduce((sum, row) => sum.map((value, k) => value + (row.v[k] ?? 0)), new Array<number>(width).fill(0));

export interface ReportParts {
  /** Everything that follows the range; cached. */
  period: (ctx: ReportContext) => Promise<Record<string, unknown>>;
  /** The "now" figures, read live on every request. */
  now?: (ctx: ReportContext) => Promise<Record<string, unknown>>;
}

/** Permission, then range, then cache, then the 5 s statement timeout; the answer is parsed with the report's own schema. */
export async function runReport<S extends z.ZodType>({ db, cache = analyticsCache, now = () => new Date() }: ReportDeps, actor: AdminActor, key: ReportKey, query: Record<string, unknown>, schema: S, parts: ReportParts): Promise<z.output<S>> {
  if (!actor.has(REPORT_ANALYTICS_PERMISSION) || !actor.has(REPORT_PERMISSIONS[key])) throw new DomainError(403, "Forbidden", "forbidden");
  const clock = now();
  const { resolved, size } = resolveReportRange(query, clock);
  const today = dayIso(tehranDay(clock));
  const previousFirst = dayIso(tehranDay(resolved.previous.from));
  const previousLast = dayIso(tehranDay(new Date(Math.max(resolved.previous.from.getTime(), resolved.previous.to.getTime() - 1))));
  const context = (tx: ReportTx): ReportContext => ({ tx, resolved, size, clock, today, previousFirst, previousLast });
  const cacheKey = [`${key}-report`, resolved.key, resolved.window.from.toISOString(), resolved.lastDay, size].join("|");
  const period = await cache.remember(cacheKey, analyticsTtl(resolved.includesToday), async () => ({
    report: key,
    range: resolved.key,
    period: { from: resolved.firstDay, to: resolved.lastDay },
    previousPeriod: { from: previousFirst, to: previousLast },
    includesToday: resolved.includesToday,
    bucketSize: size,
    ...(await withAnalyticsTimeout(db, (tx) => parts.period(context(tx)))),
  }));
  const live = parts.now ? await withAnalyticsTimeout(db, (tx) => parts.now!(context(tx))) : {};
  return schema.parse({ ...period, ...live });
}
