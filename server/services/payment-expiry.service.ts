import { VERIFICATION_GRACE_SECONDS } from "../../shared/constants/payments";
import type { Db } from "../database/types";
import * as repository from "../repositories/payment-expiry.repository";

// Payment-intent expiry (ADR-0027; wallet spec "Expiry of top-ups"). A purely local database
// transition: it never calls the payment provider, never credits and never polls. It runs lazily
// whenever a top-up is read or touched and on the worker's one-minute tick, and is idempotent and
// safe to run concurrently: each batch locks the due intents with SKIP LOCKED and moves them with a
// conditional update, so two runs never expire (or open a case for) the same intent twice.

export interface ExpirySummary {
  /** Intents moved from `open` to `expired` by this run. */
  expired: number;
  /** `no_callback` cases opened: redirected, and no processable callback arrived. */
  noCallbackCases: number;
  /** `unknown` cases opened: the verification was taken and no outcome was recorded (a crash window). */
  unknownCases: number;
}

const BATCH = 100;

/**
 * Moves every due `open` top-up to `expired` and, in the same transaction, opens the case it needs:
 * `no_callback` for a current attempt that was redirected and never got a processable callback,
 * `unknown` for one whose verification started without a recorded outcome. A failed, superseded or
 * decided attempt gets none. Optionally scoped to one user or one intent for the lazy call sites.
 */
export async function expireDueIntents(deps: { db: Db; now: () => Date }, scope: repository.ExpiryScope = {}): Promise<ExpirySummary> {
  const summary: ExpirySummary = { expired: 0, noCallbackCases: 0, unknownCases: 0 };
  // Batches until nothing due is left (or only what other runs hold); each batch is its own transaction.
  for (;;) {
    const at = deps.now();
    const batch = await deps.db.transaction(async (tx) => {
      const due = await repository.lockDueIntents(tx, at, VERIFICATION_GRACE_SECONDS, BATCH, scope);
      const expiredIds = await repository.expireIntents(tx, due.map((intent) => intent.id), at);
      let noCallback = 0;
      let unknown = 0;
      for (const candidate of await repository.unresolvedCurrentAttempts(tx, expiredIds)) {
        const reason = candidate.verificationStarted ? "unknown" : "no_callback";
        await repository.openExpiryCase(tx, { intentId: candidate.intentId, attemptId: candidate.attemptId, amountToman: candidate.amountToman, reason });
        if (reason === "unknown") unknown += 1;
        else noCallback += 1;
      }
      return { fetched: due.length, expired: expiredIds.length, noCallback, unknown };
    });
    summary.expired += batch.expired;
    summary.noCallbackCases += batch.noCallback;
    summary.unknownCases += batch.unknown;
    if (batch.fetched < BATCH) return summary;
  }
}
