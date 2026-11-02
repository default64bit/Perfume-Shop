import type { z } from "zod";
import { otpRequestSchema, otpVerifySchema } from "./auth";

/** `{ phone, locale }`: the new sign-in number (any supported format, normalized) and the SMS language. */
export const phoneChangeRequestSchema = otpRequestSchema;
export type PhoneChangeRequestInput = z.infer<typeof phoneChangeRequestSchema>;

/** `{ phone, code }`: the new number and the five-digit code sent to it. */
export const phoneChangeVerifySchema = otpVerifySchema;
export type PhoneChangeVerifyInput = z.infer<typeof phoneChangeVerifySchema>;

/** The verify answer: the account's new canonical sign-in phone. */
export interface PhoneChangeVerifyResponse {
  phone: string;
}
