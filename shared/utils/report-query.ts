import { RANGE_PRESET_KEYS, type RangePresetKey } from "../constants/analytics";
import { dayIso, dayNumber, tehranDay, CUSTOM_RANGE_MAX_DAYS } from "./business-calendar";
import { BUCKET_SIZES, automaticBucketSize, type BucketSize } from "./chart-buckets";

/**
 * The Reports toolbar state and its URL (`.specs/admin-analytics/spec.md` "Business calendar and ranges", "Reports page
 * layout"): presets stay relative (`?range=last-30-days`), a custom range is two Tehran days (`from`, `to`), `by`
 * appears only when the admin changed the bucket size and `compare=0` only when comparison is off. Invalid or unknown
 * values fall back to the default without an error.
 */
export const DEFAULT_REPORT_RANGE: RangePresetKey = "last-30-days";
export const REPORT_QUERY_KEYS = ["range", "from", "to", "by", "compare"] as const;

export type ReportRange = { kind: "preset"; key: RangePresetKey } | { kind: "custom"; from: string; to: string };
export interface ReportToolbarState {
  range: ReportRange;
  /** Set only when the admin picked a size; null means automatic. */
  by: BucketSize | null;
  compare: boolean;
}

const first = (value: unknown): string | undefined => {
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : undefined;
};
const realDay = (value: string | undefined): string | undefined => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) && dayIso(dayNumber(value)) === value ? value : undefined);

/** The days of a custom range, both included. */
export const customRangeDays = (from: string, to: string): number => dayNumber(to) - dayNumber(from) + 1;

/** Whether `from`..`to` qualifies as a custom range at `now`: From not after To, To not after today, at most two years. */
export function customRangeError(from: string, to: string, now: Date = new Date()): "order" | "future" | "too-long" | null {
  if (dayNumber(from) > dayNumber(to)) return "order";
  if (dayNumber(to) > tehranDay(now)) return "future";
  return customRangeDays(from, to) > CUSTOM_RANGE_MAX_DAYS ? "too-long" : null;
}

/** The days a range spans, used to decide which bucket sizes suit it. */
export function rangeDays(range: ReportRange, spanOfPreset: number): number {
  return range.kind === "custom" ? customRangeDays(range.from, range.to) : spanOfPreset;
}

/** Sizes that suit a range: daily up to 92 days, weekly from 2 weeks (14 days), monthly from 2 months (60 days). */
export function bucketOptions(days: number): BucketSize[] {
  return BUCKET_SIZES.filter((size) => (size === "day" ? days <= 92 : size === "week" ? days >= 14 : days >= 60));
}

/** The size actually used: the admin's pick when it suits the range, else the automatic one. */
export const effectiveBucket = (by: BucketSize | null, days: number): BucketSize => (by && bucketOptions(days).includes(by) ? by : automaticBucketSize(days));

/** Reads the URL query; anything invalid falls back to the default. */
export function parseReportToolbar(query: Record<string, unknown>, now: Date = new Date()): ReportToolbarState {
  const from = realDay(first(query.from));
  const to = realDay(first(query.to));
  let range: ReportRange = { kind: "preset", key: DEFAULT_REPORT_RANGE };
  if (from && to && customRangeError(from, to, now) === null) range = { kind: "custom", from, to };
  else {
    const key = RANGE_PRESET_KEYS.find((candidate) => candidate === first(query.range));
    if (key) range = { kind: "preset", key };
  }
  const by = BUCKET_SIZES.find((candidate) => candidate === first(query.by)) ?? null;
  return { range, by, compare: first(query.compare) !== "0" };
}

/** The URL query for a state: only what differs from the defaults. */
export function buildReportToolbarQuery(state: ReportToolbarState): Record<string, string> {
  const query: Record<string, string> = {};
  if (state.range.kind === "custom") {
    query.from = state.range.from;
    query.to = state.range.to;
  } else if (state.range.key !== DEFAULT_REPORT_RANGE) query.range = state.range.key;
  if (state.by) query.by = state.by;
  if (!state.compare) query.compare = "0";
  return query;
}

/** The API query for a report request (the same keys, without `report`). */
export const reportApiQuery = (state: ReportToolbarState): Record<string, string> => ({
  ...(state.range.kind === "custom" ? { from: state.range.from, to: state.range.to } : { range: state.range.key }),
  ...(state.by ? { by: state.by } : {}),
});
