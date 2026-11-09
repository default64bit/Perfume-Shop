import { normalizeDigits } from "./phone";

export type DigitLocale = "fa" | "en";

const PERSIAN_ZERO = 0x06f0;

/** Rewrites ASCII digits as Persian digits for `fa`; `en` shows Western digits. Other characters stay. */
export function toLocaleDigits(value: string, locale: DigitLocale): string {
  const ascii = normalizeDigits(value);
  if (locale !== "fa") return ascii;
  return ascii.replace(/[0-9]/g, (digit) => String.fromCharCode(PERSIAN_ZERO + Number(digit)));
}

/**
 * Wraps text in Unicode left-to-right isolate marks (LRI ... PDI) for interpolation into a sentence. Inside
 * right-to-left text, space-separated digit groups (`۰۹۱۲ ۳۴۵ ۶۷۸۹`) are otherwise laid out right to left, so
 * the groups appear reversed. Elements use `dir="ltr"` instead; this is for strings, such as i18n parameters.
 */
export function isolateLtr(text: string): string {
  return text ? `\u2066${text}\u2069` : text;
}

/**
 * `+989120000000` -> `0912 000 0000` in the locale's digits. In a right-to-left sentence the groups must be
 * isolated (`dir="ltr"` on the element, or `isolateLtr` for an interpolated string), or they show reversed.
 */
export function formatPhoneForDisplay(phoneE164: string, locale: DigitLocale): string {
  const match = /^\+98(9\d{2})(\d{3})(\d{4})$/.exec(phoneE164);
  const text = match ? `0${match[1]} ${match[2]} ${match[3]}` : phoneE164;
  return toLocaleDigits(text, locale);
}
