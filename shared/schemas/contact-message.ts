import { z } from "zod";
import { LOCALES } from "../constants/database-enums";
import { normalizeIranianTelephone } from "../utils/phone";

// One schema for the Contact page's form and the public submit endpoint (shop-content spec "Contact messages").

export const CONTACT_MESSAGE_NAME_MAX = 50;
export const CONTACT_MESSAGE_BODY_MIN = 10;
export const CONTACT_MESSAGE_BODY_MAX = 1000;

const invalid = { required_error: "required", invalid_type_error: "invalid" } as const;

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;

/** Trimmed, inner whitespace collapsed to single spaces, 1 to 50 characters, no control characters. */
const name = z
  .string(invalid)
  .transform((value) => value.trim().replace(/\s+/g, " "))
  .superRefine((value, ctx) => {
    if (value === "") return ctx.addIssue({ code: z.ZodIssueCode.custom, message: "required" });
    if (value.length > CONTACT_MESSAGE_NAME_MAX) return ctx.addIssue({ code: z.ZodIssueCode.custom, message: "too_long" });
    if (CONTROL.test(value)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid" });
  });

/** An Iranian mobile or landline number in any digit script, stored in its canonical `+98` form. Syntax only. */
const phone = z
  .string(invalid)
  .transform((value, ctx) => {
    if (value.trim() === "") {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "required" });
      return z.NEVER;
    }
    const canonical = normalizeIranianTelephone(value);
    if (!canonical) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid" });
      return z.NEVER;
    }
    return canonical;
  });

/** Plain text with line breaks: trimmed, 10 to 1,000 characters, no control characters (line breaks excepted). */
const message = z
  .string(invalid)
  .transform((value) => value.replace(/\r\n?/g, "\n").trim())
  .superRefine((value, ctx) => {
    if (value === "") return ctx.addIssue({ code: z.ZodIssueCode.custom, message: "required" });
    if (value.length < CONTACT_MESSAGE_BODY_MIN) return ctx.addIssue({ code: z.ZodIssueCode.custom, message: "too_short" });
    if (value.length > CONTACT_MESSAGE_BODY_MAX) return ctx.addIssue({ code: z.ZodIssueCode.custom, message: "too_long" });
    if (CONTROL.test(value)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid" });
  });

/** The fields a visitor fills in; the form validates these before it asks for a token. */
export const contactMessageFieldsSchema = z.object({
  givenName: name,
  familyName: name,
  phone,
  message,
});

/**
 * `POST /api/v1/public/contact`: the fields, the language the visitor is using, the single-use form token and the
 * hidden honeypot field (`website`), which people never fill in.
 */
export const contactMessageSubmitSchema = contactMessageFieldsSchema.extend({
  locale: z.enum(LOCALES, { errorMap: () => ({ message: "invalid" }) }),
  token: z.string(invalid).min(1, "required").max(300, "invalid"),
  website: z.string().max(1000).optional(),
});

export type ContactMessageFields = z.output<typeof contactMessageFieldsSchema>;
export type ContactMessageSubmit = z.output<typeof contactMessageSubmitSchema>;

/** `GET /api/v1/public/contact/token`: a signed single-use token (id and issued time inside it). */
export interface ContactFormToken {
  token: string;
  /** ISO instant the token was issued; it is accepted from 3 seconds to 2 hours after this. */
  issuedAt: string;
}
