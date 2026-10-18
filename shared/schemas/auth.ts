import { z } from "zod";
import { normalizeIranianMobile } from "../utils/phone";

/** A phone typed in any supported format, normalized to `+989XXXXXXXXX` (client and server alike). */
export const phoneSchema = z
  .string({ required_error: "required", invalid_type_error: "invalid" })
  .transform((value, ctx) => {
    const normalized = normalizeIranianMobile(value);
    if (!normalized) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid_phone" });
      return z.NEVER;
    }
    return normalized;
  });

export const otpRequestSchema = z.object({
  phone: phoneSchema,
  locale: z.enum(["fa", "en"]),
});

export type OtpRequestInput = z.infer<typeof otpRequestSchema>;

export interface OtpRequestResponse {
  phone: string;
  /** Seconds until the active code expires (relative; a resend does not extend it). */
  expiresIn: number;
  /** Seconds until another SMS may be requested. */
  resendIn: number;
  /** Present only for the mock SMS adapter in `local`/`test`. */
  testCode?: string;
}
