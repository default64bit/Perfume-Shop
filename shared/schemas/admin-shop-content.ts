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

// ---------------------------------------------------------------------------------------------------------------
// About (.specs/shop-content/spec.md "Bilingual About content", .specs/admin-shop-content/spec.md "About tab").
// One whole document: both languages publish together. The body is rich-text HTML that the server sanitizes.

export const ABOUT_EXCERPT_MIN = 20;
export const ABOUT_EXCERPT_MAX = 400;
/** The stored (sanitized) body HTML. The raw request is capped higher so the sanitizer's `rel` additions fit. */
export const ABOUT_BODY_MAX = 20_000;
export const ABOUT_BODY_INPUT_MAX = 60_000;
export const ABOUT_HIGHLIGHTS_MAX = 3;
export const ABOUT_HIGHLIGHT_TITLE_MAX = 40;
export const ABOUT_HIGHLIGHT_LINE_MAX = 120;
export const ABOUT_ALT_MAX = 150;

/** A required text: trimmed, line breaks kept when `multiline`, control characters rejected. */
function requiredText(min: number, max: number, { multiline = false }: { multiline?: boolean } = {}) {
  return z
    .string({ required_error: "required", invalid_type_error: "invalid" })
    .transform((value) => value.replace(/\r\n?/g, "\n").trim())
    .superRefine((value, ctx) => {
      if (value === "") return ctx.addIssue({ code: z.ZodIssueCode.custom, message: "required" });
      if (value.length < min) return ctx.addIssue({ code: z.ZodIssueCode.custom, message: "too_short" });
      if (value.length > max) return ctx.addIssue({ code: z.ZodIssueCode.custom, message: "too_long" });
      if (CONTROL.test(value) || (!multiline && value.includes("\n"))) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid" });
    });
}

const bodyHtml = z
  .string({ required_error: "required", invalid_type_error: "invalid" })
  .transform((value) => value.trim())
  .superRefine((value, ctx) => {
    if (value === "") return ctx.addIssue({ code: z.ZodIssueCode.custom, message: "required" });
    // Tabs and line breaks are ordinary whitespace inside markup; any other control character is not.
    if (value.length > ABOUT_BODY_INPUT_MAX) return ctx.addIssue({ code: z.ZodIssueCode.custom, message: "too_long" });
    if (CONTROL.test(value)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid" });
  });

const highlight = z.object({
  titleFa: requiredText(1, ABOUT_HIGHLIGHT_TITLE_MAX),
  titleEn: requiredText(1, ABOUT_HIGHLIGHT_TITLE_MAX),
  lineFa: requiredText(1, ABOUT_HIGHLIGHT_LINE_MAX),
  lineEn: requiredText(1, ABOUT_HIGHLIGHT_LINE_MAX),
});

export type AboutHighlight = z.output<typeof highlight>;

/**
 * `PUT about`: the whole document. The hero follows the shared image convention: `imageMediaObjectId` omitted leaves
 * it alone, `null` removes it (and both alts), an id attaches a staged `about` upload and then both alts are required.
 */
export const aboutSaveSchema = z
  .object({
    excerptFa: requiredText(ABOUT_EXCERPT_MIN, ABOUT_EXCERPT_MAX, { multiline: true }),
    excerptEn: requiredText(ABOUT_EXCERPT_MIN, ABOUT_EXCERPT_MAX, { multiline: true }),
    bodyHtmlFa: bodyHtml,
    bodyHtmlEn: bodyHtml,
    highlights: z.array(highlight, { required_error: "required", invalid_type_error: "invalid" }).max(ABOUT_HIGHLIGHTS_MAX, "too_many").default([]),
    imageMediaObjectId: z.string().uuid("invalid").nullish(),
    imageAltFa: z.string({ invalid_type_error: "invalid" }).nullish(),
    imageAltEn: z.string({ invalid_type_error: "invalid" }).nullish(),
    expectedUpdatedAt,
  })
  .superRefine((input, ctx) => {
    if (!input.imageMediaObjectId) return;
    for (const key of ["imageAltFa", "imageAltEn"] as const) {
      const alt = (input[key] ?? "").trim();
      if (alt === "") ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: "required" });
      else if (alt.length > ABOUT_ALT_MAX) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: "too_long" });
      else if (CONTROL.test(alt) || alt.includes("\n")) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: "invalid" });
    }
  })
  .transform((input) => ({
    ...input,
    imageAltFa: input.imageAltFa === undefined ? undefined : (input.imageAltFa?.trim() || null),
    imageAltEn: input.imageAltEn === undefined ? undefined : (input.imageAltEn?.trim() || null),
  }));

export type AboutSaveBody = z.output<typeof aboutSaveSchema>;

export interface AboutHeroImage {
  mediaObjectId: string;
  url: string;
  width: number;
  height: number;
  altFa: string;
  altEn: string;
}

/** `GET about` (admin): the saved document, or the empty form when it was never saved. */
export interface AdminAbout {
  /** False until the first save (the status badge reads "Not published yet"). */
  published: boolean;
  excerptFa: string;
  excerptEn: string;
  bodyHtmlFa: string;
  bodyHtmlEn: string;
  highlights: AboutHighlight[];
  image: AboutHeroImage | null;
  /** ISO instant; send it back as `expectedUpdatedAt`. */
  updatedAt: string;
  updatedByName: string | null;
}

/** `GET /api/v1/public/about`: both languages in one response; absent fields are omitted. */
export interface PublicAbout {
  published: boolean;
  excerpt?: { fa: string; en: string };
  bodyHtml?: { fa: string; en: string };
  highlights?: { title: { fa: string; en: string }; line: { fa: string; en: string } }[];
  hero?: { url: string; width: number; height: number; alt: { fa: string; en: string } };
}

// ---------------------------------------------------------------------------------------------------------------
// FAQ (.specs/shop-content/spec.md "FAQ entries and ordering", .specs/admin-shop-content/spec.md "FAQ tab").
// Plain text in both languages; every saved entry is public at once. Limits are per language.

export const FAQ_QUESTION_MAX = 200;
export const FAQ_ANSWER_MAX = 2000;

const faqTexts = {
  questionFa: requiredText(1, FAQ_QUESTION_MAX),
  questionEn: requiredText(1, FAQ_QUESTION_MAX),
  answerFa: requiredText(1, FAQ_ANSWER_MAX, { multiline: true }),
  answerEn: requiredText(1, FAQ_ANSWER_MAX, { multiline: true }),
};

/** `POST faqs`: a new entry, appended to the end. */
export const faqCreateSchema = z.object(faqTexts);
export type FaqCreateBody = z.output<typeof faqCreateSchema>;

/** `PUT faqs/{id}`: the four texts with the version the admin loaded (`409 stale_content` when it moved on). */
export const faqUpdateSchema = z.object({ ...faqTexts, expectedUpdatedAt });
export type FaqUpdateBody = z.output<typeof faqUpdateSchema>;

/** `PUT faqs/order`: every current entry exactly once, in the new order (`409 stale_order` otherwise). */
export const faqOrderSchema = z.object({
  ids: z
    .array(z.string(invalid).uuid("invalid"), { required_error: "required", invalid_type_error: "invalid" })
    .refine((ids) => new Set(ids).size === ids.length, "duplicate"),
});
export type FaqOrderBody = z.output<typeof faqOrderSchema>;

/** One FAQ entry as the admin sees it; `position` is 1-based in public order. */
export interface AdminFaq {
  id: string;
  position: number;
  questionFa: string;
  questionEn: string;
  answerFa: string;
  answerEn: string;
  /** ISO instant; send it back as `expectedUpdatedAt`. */
  updatedAt: string;
}

/** `GET faqs` and `PUT faqs/order`: every entry in public order (there is no pagination). */
export interface AdminFaqList {
  items: AdminFaq[];
}
