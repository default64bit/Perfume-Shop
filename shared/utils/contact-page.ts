// Pure helpers behind the public Contact page (contact-page spec): the order number a link from an order carries,
// the form's local validation messages, and the head's reciprocal hreflang pair.

import { contactMessageFieldsSchema } from "../schemas/contact-message";

/** `?order=` is honoured only as digits (at most 12 of them); anything else is ignored. */
export function orderNumberFromQuery(value: unknown): string | null {
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === "string" && /^\d{1,12}$/.test(first) ? first : null;
}

export const CONTACT_FIELDS = ["givenName", "familyName", "phone", "message"] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];
export type ContactFieldErrors = Partial<Record<ContactField, string>>;
export type ContactValues = Record<ContactField, string>;

/**
 * Runs the same schema the API uses and keeps the first error code per field (`required`, `invalid`,
 * `too_long`, `too_short`). The fields come back in form order so the page can focus the first invalid one.
 */
export function validateContactFields(values: ContactValues): { ok: true } | { ok: false; errors: ContactFieldErrors; first: ContactField } {
  const result = contactMessageFieldsSchema.safeParse(values);
  if (result.success) return { ok: true };
  const errors: ContactFieldErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0] as ContactField | undefined;
    if (field && !errors[field]) errors[field] = issue.message;
  }
  const first = CONTACT_FIELDS.find((field) => errors[field]) ?? "message";
  return { ok: false, errors, first };
}

/** The reciprocal `hreflang` pair for the Contact page plus `x-default` (the Persian page). `origin` is the site origin. */
export function contactAlternates(origin: string): { hreflang: string; href: string }[] {
  const base = origin.replace(/\/+$/, "");
  return [
    { hreflang: "fa-IR", href: `${base}/contact` },
    { hreflang: "en", href: `${base}/en/contact` },
    { hreflang: "x-default", href: `${base}/contact` },
  ];
}

/** Digits and a leading plus only, for a `tel:` link. */
export function telHref(phone: string): string {
  const trimmed = phone.trim();
  return `tel:${trimmed.startsWith("+") ? "+" : ""}${trimmed.replace(/\D/g, "")}`;
}
