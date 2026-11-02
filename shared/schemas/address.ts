import { z } from "zod";
import { isProvinceKey } from "../utils/provinces";
import { normalizeDigits } from "../utils/phone";
import { phoneSchema } from "./auth";

/** A user keeps at most this many saved addresses (profile spec "Manage saved addresses"; inferred cap, unapproved). */
export const ADDRESS_LIMIT = 10;
export const ADDRESS_LABEL_MAX = 30;
export const ADDRESS_PLACE_MAX = 60;
export const ADDRESS_TEXT_MAX = 300;

// Any control character (C0, DEL, C1) is refused in a single-line field; the address text may also
// contain line breaks. Format characters such as the Persian zero-width non-joiner stay.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
// eslint-disable-next-line no-control-regex
const CONTROL_EXCEPT_NEWLINE = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/;

/** Trimmed free text, 1 to `max` characters (counted as characters, not UTF-16 units), any script. */
function text(max: number, multiline = false) {
  return z
    .string({ required_error: "required", invalid_type_error: "invalid" })
    .transform((value, ctx) => {
      const cleaned = (multiline ? value.replace(/\r\n?/g, "\n") : value).trim();
      if ((multiline ? CONTROL_EXCEPT_NEWLINE : CONTROL).test(cleaned)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "control_characters" });
        return z.NEVER;
      }
      if (cleaned === "") {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "required" });
        return z.NEVER;
      }
      if ([...cleaned].length > max) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "too_long" });
        return z.NEVER;
      }
      return cleaned;
    });
}

/** One of the 31 province keys of `shared/constants/provinces.ts`; empty is `required`, anything else that is not a key is `invalid`. */
const province = z
  .string({ required_error: "required", invalid_type_error: "invalid" })
  .transform((value, ctx) => {
    const cleaned = value.trim();
    if (cleaned === "") {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "required" });
      return z.NEVER;
    }
    if (!isProvinceKey(cleaned)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid" });
      return z.NEVER;
    }
    return cleaned;
  });

/** The optional label: a blank value or `null` means no label. */
const label = z
  .union([z.string({ invalid_type_error: "invalid" }), z.null()])
  .transform((value, ctx) => {
    const cleaned = (value ?? "").trim();
    if (cleaned === "") return null;
    if (CONTROL.test(cleaned)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "control_characters" });
      return z.NEVER;
    }
    if ([...cleaned].length > ADDRESS_LABEL_MAX) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "too_long" });
      return z.NEVER;
    }
    return cleaned;
  });

/** Exactly ten digits; Persian and Arabic-Indic digits are accepted, spaces and dashes are ignored. */
const postalCode = z
  .string({ required_error: "required", invalid_type_error: "invalid" })
  .transform((value, ctx) => {
    const digits = normalizeDigits(value).replace(/[\s-]/g, "");
    if (!/^\d{10}$/.test(digits)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid_postal_code" });
      return z.NEVER;
    }
    return digits;
  });

/** The delivery fields a saved address and an admin's pre-shipment correction share. */
const fields = {
  province,
  city: text(ADDRESS_PLACE_MAX),
  postalCode,
  addressText: text(ADDRESS_TEXT_MAX, true),
  /** An Iranian mobile number stored as `+989XXXXXXXXX`; landlines are not accepted in v1. */
  recipientPhone: phoneSchema,
};

export const addressFieldSchemas = fields;

/**
 * One address as the shared form submits it, for the profile and for checkout. Only these fields:
 * a stray key such as the default flag or an owner is refused. The label is optional and comes out
 * as `null` when there is none.
 */
export const addressInputSchema = z.object({ label: label.optional().transform((value) => value ?? null), ...fields }).strict();
export type AddressInput = z.infer<typeof addressInputSchema>;

/** `PATCH`: any subset of the same fields, cleaned the same way; `label: null` clears the label. */
export const addressUpdateSchema = z
  .object({ label: label.optional(), ...Object.fromEntries(Object.entries(fields).map(([key, schema]) => [key, schema.optional()])) } as {
    label: z.ZodOptional<typeof label>;
  } & { [K in keyof typeof fields]: z.ZodOptional<(typeof fields)[K]> })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "empty" });
export type AddressUpdateInput = z.infer<typeof addressUpdateSchema>;

/** The address as the API returns it. The phone is canonical `+989XXXXXXXXX`. */
export interface AddressResponse {
  id: string;
  label: string | null;
  /** A key of `shared/constants/provinces.ts`; show it with `provinceName`. */
  province: string;
  city: string;
  postalCode: string;
  addressText: string;
  recipientPhone: string;
  isDefault: boolean;
  createdAt: string;
}

export interface AddressListResponse {
  items: AddressResponse[];
}
