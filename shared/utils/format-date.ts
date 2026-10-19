export type DateLocale = "fa" | "en";

/**
 * A stored UTC timestamp as a date in the business time zone (`Asia/Tehran`): Jalali with Persian
 * digits for `fa`, Gregorian with Western digits for `en` (localization spec).
 */
export function formatDate(iso: string | Date, locale: DateLocale): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(locale === "fa" ? "fa-IR-u-ca-persian-nu-arabext" : "en-GB-u-ca-gregory-nu-latn", {
    timeZone: "Asia/Tehran",
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}
