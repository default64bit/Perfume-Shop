import { formatToman } from "./mega-menu";
import type { DigitLocale } from "./locale-digits";
import { normalizeDigits } from "./phone";

// The Add balance field (wallet spec "The top-up lifecycle"): the shopper types digits in either
// script and the field live-formats them with thousands separators in the locale's digits. The value
// that goes to the server is always the integer Toman parsed from the digits.

/** The most digits that can matter: the largest limit is 100,000,000 (nine digits). */
const MAX_DIGITS = 12;

/** The ASCII digits of whatever was typed (Persian, Arabic-Indic or Western); everything else is dropped. */
export function amountDigits(input: string): string {
  return normalizeDigits(input).replace(/\D/g, "").slice(0, MAX_DIGITS).replace(/^0+(?=\d)/, "");
}

/** The integer Toman typed, or null when there is no digit. */
export function parseAmount(input: string): number | null {
  const digits = amountDigits(input);
  return digits === "" ? null : Number(digits);
}

/**
 * Re-renders a typed value with thousands separators in the locale's digits and says where the caret
 * goes: after the same number of digits it was after before, so typing in the middle does not jump.
 */
export function formatAmountInput(input: string, caret: number, locale: DigitLocale): { text: string; caret: number } {
  const digitsBeforeCaret = amountDigits(input.slice(0, caret)).length;
  const amount = parseAmount(input);
  if (amount === null) return { text: "", caret: 0 };
  const text = formatToman(amount, locale);
  let seen = 0;
  let position = 0;
  while (position < text.length && seen < digitsBeforeCaret) {
    if (/\p{Nd}/u.test(text[position]!)) seen += 1;
    position += 1;
  }
  return { text, caret: position };
}

export type AmountError = "required" | "too_small" | "too_large";

/** Why the amount cannot be sent, against the limits `GET /api/v1/me/wallet` reports; undefined when it can. */
export function validateAmount(amount: number | null, limits: { minToman: number; maxToman: number }): AmountError | undefined {
  if (amount === null || amount <= 0) return "required";
  if (amount < limits.minToman) return "too_small";
  if (amount > limits.maxToman) return "too_large";
  return undefined;
}
