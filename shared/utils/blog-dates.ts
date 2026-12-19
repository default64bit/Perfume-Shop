import { splitInstant } from "./tehran-time";

/** Gregorian calendar day (`YYYY-MM-DD`) of a UTC instant in `Asia/Tehran`. */
export function tehranCalendarDay(instant: Date | string | number): string | null {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return null;
  return splitInstant(date).date;
}

/**
 * Public Articles show "Last updated" only when `contentUpdatedAt` falls on a strictly later
 * `Asia/Tehran` calendar day than `publishedAt` (.specs/blog/spec.md "Dedicated Article reading page").
 * Same-day edits keep JSON-LD `dateModified` updated without cluttering the visible header.
 */
export function shouldShowLastUpdated(
  publishedAt: Date | string | number | null | undefined,
  contentUpdatedAt: Date | string | number | null | undefined,
): boolean {
  if (publishedAt == null || contentUpdatedAt == null) return false;
  const publishedDay = tehranCalendarDay(publishedAt);
  const updatedDay = tehranCalendarDay(contentUpdatedAt);
  if (!publishedDay || !updatedDay) return false;
  return updatedDay > publishedDay;
}
