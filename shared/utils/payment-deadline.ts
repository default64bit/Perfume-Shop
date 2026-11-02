import { PAYMENT_BASE_MINUTES, PAYMENT_MAX_REDIRECTS, PAYMENT_REDIRECT_EXTENSION_MINUTES } from "../constants/payments";

/**
 * A payment's deadline after `redirectCount` shopper-initiated redirects: the creation time plus 15
 * minutes plus 10 minutes per redirect, so 45 minutes at most (payments spec "Zarinpal uses hosted
 * redirect, callback, then server verification"; wallet spec "The top-up lifecycle"). It is computed
 * from the creation time every time, never by adding to a previous deadline.
 */
export function paymentDeadline(createdAt: Date, redirectCount: number): Date {
  if (!Number.isInteger(redirectCount) || redirectCount < 0 || redirectCount > PAYMENT_MAX_REDIRECTS) {
    throw new RangeError(`redirectCount must be a whole number from 0 to ${PAYMENT_MAX_REDIRECTS}`);
  }
  return new Date(createdAt.getTime() + (PAYMENT_BASE_MINUTES + PAYMENT_REDIRECT_EXTENSION_MINUTES * redirectCount) * 60_000);
}
