import { dayIso, dayNumber, monthStart, weekStart, type DayNumber } from "./business-calendar";

// Trend-chart buckets (`.specs/admin-analytics/spec.md` "Business calendar and ranges"): one point per Tehran day,
// Business week (Saturday to Friday) or Jalali month. The server builds them; the browser never re-buckets.

export const BUCKET_SIZES = ["day", "week", "month"] as const;
export type BucketSize = (typeof BUCKET_SIZES)[number];

/** Automatic size: daily up to 31 days, weekly from 32 to 180, monthly beyond that. */
export const automaticBucketSize = (days: number): BucketSize => (days <= 31 ? "day" : days <= 180 ? "week" : "month");

export interface ChartBucket {
  /** First Tehran day of the bucket inside the range (`YYYY-MM-DD`). */
  from: string;
  /** Last Tehran day of the bucket inside the range. */
  to: string;
  /** Cut off by the range, or not finished yet (it includes today): drawn hatched and said to be "so far". */
  partial: boolean;
}

const naturalStart = (day: DayNumber, size: BucketSize): DayNumber => (size === "day" ? day : size === "week" ? weekStart(day) : monthStart(day));

/** The first day after the bucket that starts at `start`. */
function naturalEnd(start: DayNumber, size: BucketSize): DayNumber {
  if (size === "day") return start + 1;
  if (size === "week") return start + 7;
  return monthStart(start + 32); // a Jalali month has 29 to 31 days, so 32 days later is in the next month
}

/** The buckets covering the Tehran days `firstDay..lastDay` (inclusive), oldest first. `today` decides which one is unfinished. */
export function bucketsOf(firstDay: string, lastDay: string, size: BucketSize, today: string): ChartBucket[] {
  const first = dayNumber(firstDay);
  const last = dayNumber(lastDay);
  const now = dayNumber(today);
  const buckets: ChartBucket[] = [];
  for (let start = naturalStart(first, size); start <= last; ) {
    const end = naturalEnd(start, size); // exclusive
    const from = Math.max(start, first);
    const to = Math.min(end - 1, last);
    buckets.push({ from: dayIso(from), to: dayIso(to), partial: start < first || end - 1 > last || end - 1 >= now });
    start = end;
  }
  return buckets;
}
