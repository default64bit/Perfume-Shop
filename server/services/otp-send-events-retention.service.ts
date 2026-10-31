import type { Db } from "../database/types";
import { deleteSentBefore } from "../repositories/otp-send-events.repository";
import { LONGEST_WINDOW_SECONDS } from "./otp-limits";

/**
 * Deletes OTP send events (phone, IP hash, user) older than the longest rolling limit window (24 hours, data-model
 * doc). A rolling window counts only sends strictly inside it, so a row at or past the cutoff can no longer change
 * any limit and removing it never lifts a block early. Idempotent; returns the number of rows removed.
 */
export async function purgeOtpSendEvents({ db, now }: { db: Db; now: () => Date }): Promise<number> {
  return deleteSentBefore(db, new Date(now().getTime() - LONGEST_WINDOW_SECONDS * 1000));
}
