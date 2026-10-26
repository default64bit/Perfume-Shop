import { SMS_TEMPLATES, type SmsEventKey, type SmsTokenName } from "../constants/notification-catalog";
import type { Locale } from "../constants/database-enums";
import { toLocaleDigits } from "./locale-digits";
import { formatToman } from "./mega-menu";

export type SmsTokenValues = Partial<Record<SmsTokenName, number | string>>;

function formatToken(name: SmsTokenName, value: number | string, locale: Locale): string {
  // An order number is plain digits; money is grouped; a tracking code is shown exactly as typed.
  if (name === "number") return toLocaleDigits(String(value), locale);
  if (name === "total" || name === "amount") return formatToman(Number(value), locale);
  return String(value);
}

/**
 * The provider-template token values for an SMS event, in the template's order, formatted for the order's
 * checkout locale (Persian digits and `٬` grouping for `fa`, Western digits and commas for `en`). A token
 * the event needs but the caller did not supply throws: providers reject empty tokens.
 */
export function formatSmsTokens(event: SmsEventKey, values: SmsTokenValues, locale: Locale): string[] {
  return SMS_TEMPLATES[event].tokens.map((name) => {
    const value = values[name];
    if (value === undefined || value === "") throw new Error(`SMS event ${event} needs a ${name} token`);
    return formatToken(name, value, locale);
  });
}
