import { z } from "zod";

// Shared by the admin Shop content API (Zod at the boundary) and, later, its page
// (.specs/shop-content/spec.md "Optional public contact information", .specs/admin-shop-content/spec.md).
// Every Contact field is optional: a blank value is stored as null and never shown publicly.

export const CONTACT_EMAIL_MAX = 120;
export const CONTACT_PHONE_MIN = 5;
export const CONTACT_PHONE_MAX = 25;
export const CONTACT_PHONE_MIN_DIGITS = 3;
export const CONTACT_HOURS_MAX = 300;
export const CONTACT_ADDRESS_MAX = 500;
export const CONTACT_MAPS_URL_MAX = 2000;
export const CONTACT_LINK_PLATFORM_MAX = 40;
export const CONTACT_LINK_URL_MAX = 500;
export const CONTACT_MESSAGING_LINKS_MAX = 6;
export const CONTACT_SOCIAL_LINKS_MAX = 8;

const invalid = { required_error: "required", invalid_type_error: "invalid" } as const;

/** The version of the contact record the admin loaded; a changed record answers `409 stale_content`. */
export const expectedUpdatedAt = z.string(invalid).datetime({ offset: true, message: "invalid" });

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;

/** A single-line value: trimmed, no control characters; blank (or `null`) becomes `null`. */
function optionalText(max: number, { multiline = false }: { multiline?: boolean } = {}) {
  return z
    .union([z.string(), z.null()], { errorMap: () => ({ message: "invalid" }) })
    .optional()
    .transform((value) => {
      const text = (value ?? "").replace(/\r\n?/g, "\n").trim();
      return text === "" ? null : text;
    })
    .superRefine((value, ctx) => {
      if (value === null) return;
      if (value.length > max) return ctx.addIssue({ code: z.ZodIssueCode.custom, message: "too_long" });
      if (CONTROL.test(value) || (!multiline && value.includes("\n"))) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid" });
    });
}

/** An absolute `http(s)` URL with a host and no whitespace inside; nothing is fetched or checked on the network. */
export function isHttpUrl(value: string): boolean {
  if (/\s/.test(value) || !/^https?:\/\/[^/?#]/i.test(value)) return false;
  try {
    return new URL(value).hostname !== "";
  } catch {
    return false;
  }
}

const url = (max: number) =>
  optionalText(max).superRefine((value, ctx) => {
    if (value !== null && value.length <= max && !isHttpUrl(value)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid" });
  });

const email = optionalText(CONTACT_EMAIL_MAX).superRefine((value, ctx) => {
  if (value !== null && value.length <= CONTACT_EMAIL_MAX && !z.string().email().safeParse(value).success) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid" });
});

/** Shown exactly as typed: digits in any script, spaces, plus, hyphen and parentheses, at least three digits. */
const phone = optionalText(CONTACT_PHONE_MAX).superRefine((value, ctx) => {
  if (value === null || value.length > CONTACT_PHONE_MAX) return;
  const digits = value.match(/\p{Nd}/gu)?.length ?? 0;
  if (value.length < CONTACT_PHONE_MIN) return ctx.addIssue({ code: z.ZodIssueCode.custom, message: "too_short" });
  if (!/^[\p{Nd}\s+\-()]+$/u.test(value) || digits < CONTACT_PHONE_MIN_DIGITS) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid" });
});

const linkRow = z.object({
  platform: z
    .string(invalid)
    .transform((value) => value.trim())
    .superRefine((value, ctx) => {
      if (value === "") return ctx.addIssue({ code: z.ZodIssueCode.custom, message: "required" });
      if (value.length > CONTACT_LINK_PLATFORM_MAX) return ctx.addIssue({ code: z.ZodIssueCode.custom, message: "too_long" });
      if (CONTROL.test(value) || value.includes("\n")) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid" });
    }),
  url: z
    .string(invalid)
    .transform((value) => value.trim())
    .superRefine((value, ctx) => {
      if (value === "") return ctx.addIssue({ code: z.ZodIssueCode.custom, message: "required" });
      if (value.length > CONTACT_LINK_URL_MAX) return ctx.addIssue({ code: z.ZodIssueCode.custom, message: "too_long" });
      if (!isHttpUrl(value)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid" });
    }),
});

/** Platform labels are unique within a group, compared without regard to case; the later row carries the error. */
function linkList(max: number) {
  return z
    .array(linkRow, { required_error: "required", invalid_type_error: "invalid" })
    .max(max, "too_many")
    .superRefine((rows, ctx) => {
      const seen = new Set<string>();
      rows.forEach((row, index) => {
        const key = row.platform.toLowerCase();
        if (key !== "" && seen.has(key)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "duplicate", path: [index, "platform"] });
        seen.add(key);
      });
    });
}

/**
 * `PUT contact`: the whole document. Fields default to "not set" so a fully empty save is valid; the two link
 * lists are replaced as sent, in the order sent.
 */
export const contactSaveSchema = z.object({
  email,
  phone,
  hoursFa: optionalText(CONTACT_HOURS_MAX, { multiline: true }),
  hoursEn: optionalText(CONTACT_HOURS_MAX, { multiline: true }),
  addressFa: optionalText(CONTACT_ADDRESS_MAX, { multiline: true }),
  addressEn: optionalText(CONTACT_ADDRESS_MAX, { multiline: true }),
  mapsUrl: url(CONTACT_MAPS_URL_MAX),
  messagingLinks: linkList(CONTACT_MESSAGING_LINKS_MAX).default([]),
  socialLinks: linkList(CONTACT_SOCIAL_LINKS_MAX).default([]),
  expectedUpdatedAt,
});

export type ContactSaveBody = z.output<typeof contactSaveSchema>;

export interface ContactLinkRow {
  platform: string;
  url: string;
}

/** `GET contact`: every value (null when not set), both link lists in saved order, the record's version and the last editor. */
export interface AdminContact {
  email: string | null;
  phone: string | null;
  hoursFa: string | null;
  hoursEn: string | null;
  addressFa: string | null;
  addressEn: string | null;
  mapsUrl: string | null;
  messagingLinks: ContactLinkRow[];
  socialLinks: ContactLinkRow[];
  /** ISO instant; send it back as `expectedUpdatedAt`. */
  updatedAt: string;
  /** The last editor's name (or phone), or null when never edited. */
  updatedByName: string | null;
  /** Whether anything at all is configured (the tab's "Configured" badge). */
  configured: boolean;
}
