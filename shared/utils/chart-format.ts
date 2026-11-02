import type { ChartBucket, BucketSize } from "./chart-buckets";
import { formatDate, type DateLocale } from "./format-date";

// Chart text (`.specs/admin-analytics/spec.md` "Numbers"): Intl labels for a category axis, compact axis ticks
// and the full tooltip dates. A Tehran day is a calendar date, so it is formatted from UTC noon of that date.

const noon = (day: string) => new Date(`${day}T12:00:00Z`);
const cleanLocale = (locale: DateLocale) => (locale === "fa" ? "fa-IR-u-ca-persian-nu-arabext" : "en-GB-u-ca-gregory-nu-latn");

/** The axis label of a bucket: the day for a day or week (its first day), the Jalali month and year for a month in `fa`. */
export function bucketLabel(bucket: ChartBucket, size: BucketSize, locale: DateLocale): string {
  if (size === "month" && locale === "fa") {
    const parts = new Intl.DateTimeFormat(cleanLocale(locale), { timeZone: "UTC", month: "long", year: "numeric" }).formatToParts(noon(bucket.from));
    return `${parts.find((part) => part.type === "month")?.value} ${parts.find((part) => part.type === "year")?.value}`;
  }
  return new Intl.DateTimeFormat(cleanLocale(locale), { timeZone: "UTC", month: "short", day: "numeric" }).format(noon(bucket.from));
}

/** The full period of a bucket for a tooltip or a table row: one date for a day, "from – to" otherwise. */
export function bucketPeriod(bucket: ChartBucket, locale: DateLocale): string {
  const from = formatDate(noon(bucket.from), locale);
  return bucket.from === bucket.to ? from : `${from} – ${formatDate(noon(bucket.to), locale)}`;
}

/** An axis tick: «۴۸ میلیون» in `fa`, "48M" in `en`; a negative tick keeps a real minus sign. */
export function compactTick(value: number, locale: DateLocale): string {
  const text = new Intl.NumberFormat(locale === "fa" ? "fa-IR-u-nu-arabext" : "en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
  return text.replace(/^-/, "−");
}

