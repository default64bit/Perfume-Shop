import { normalizeDigits } from "./phone";

// The shopper's refund details (refunds spec "Refund details form"): a card number or an IBAN (Sheba) and the account
// holder's name. Syntax and check digits only; nothing is looked up. Shared by the form and the server, which
// never trusts the browser's check.

export const DESTINATION_KINDS = ["card", "iban"] as const;
export type DestinationKind = (typeof DESTINATION_KINDS)[number];

export const HOLDER_NAME_MIN = 2;
export const HOLDER_NAME_MAX = 100;

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** The Luhn check of a digit string. */
export function luhnValid(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = digits.charCodeAt(index) - 48;
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

/** The ISO 7064 mod-97 check of a full IBAN (`IR` + 2 check digits + 22 digits). */
export function iban97Valid(iban: string): boolean {
  const rearranged = `${iban.slice(4)}${iban.slice(0, 4)}`;
  let remainder = 0;
  for (const char of rearranged) {
    const code = char.charCodeAt(0);
    // Letters count as 10 to 35 (two digits), digits as themselves.
    const part = code >= 65 && code <= 90 ? String(code - 55) : char;
    for (const digit of part) remainder = (remainder * 10 + (digit.charCodeAt(0) - 48)) % 97;
  }
  return remainder === 1;
}

export type DestinationError = "required" | "invalid_card" | "invalid_iban" | "invalid_kind" | "holder_too_short" | "holder_too_long" | "control_characters";

export type DestinationResult =
  | { ok: true; kind: DestinationKind; value: string; holderName: string }
  | { ok: false; errors: Partial<Record<"kind" | "value" | "holderName", DestinationError>> };

/**
 * Cleans and checks one destination. A card is 16 digits with a valid Luhn check; an IBAN is `IR` + 24 digits
 * (the `IR` may be left off) with a valid mod-97 check; Persian and Arabic-Indic digits, spaces and dashes are
 * accepted and removed. The holder's name is trimmed with inner spaces collapsed, 2 to 100 characters.
 */
export function parseRefundDestination(input: { kind?: unknown; value?: unknown; holderName?: unknown }): DestinationResult {
  const errors: Partial<Record<"kind" | "value" | "holderName", DestinationError>> = {};
  const kind = DESTINATION_KINDS.find((candidate) => candidate === input.kind);
  if (!kind) errors.kind = "invalid_kind";

  let value = "";
  const raw = typeof input.value === "string" ? normalizeDigits(input.value).replace(/[\s-]/g, "").toUpperCase() : "";
  if (kind && raw === "") errors.value = "required";
  else if (kind === "card") {
    if (/^\d{16}$/.test(raw) && luhnValid(raw)) value = raw;
    else errors.value = "invalid_card";
  } else if (kind === "iban") {
    const full = /^\d{24}$/.test(raw) ? `IR${raw}` : raw;
    if (/^IR\d{24}$/.test(full) && iban97Valid(full)) value = full;
    else errors.value = "invalid_iban";
  }

  const name = typeof input.holderName === "string" ? input.holderName : "";
  const holderName = name.replace(/\s+/g, " ").trim();
  if (CONTROL.test(name.replace(/\s/g, " "))) errors.holderName = "control_characters";
  else if ([...holderName].length < HOLDER_NAME_MIN) errors.holderName = holderName === "" ? "required" : "holder_too_short";
  else if ([...holderName].length > HOLDER_NAME_MAX) errors.holderName = "holder_too_long";

  return Object.keys(errors).length > 0 || !kind ? { ok: false, errors } : { ok: true, kind, value, holderName };
}
