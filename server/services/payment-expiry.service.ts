import { VERIFICATION_GRACE_SECONDS } from "../../shared/constants/payments";
import type { Db } from "../database/types";
import * as repository from "../repositories/payment-expiry.repository";
import { endPendingOrder } from "./order-ending.service";
import { raiseCaseAttention } from "./reconciliation-attention.service";

// Payment-intent expiry (ADR-0027; wallet spec "Expiry of top-ups"; checkout spec "Continue payment and
// cancel"). A purely local database transition: it never calls the payment provider, never credits and
// never polls. It runs lazily whenever a top-up or a shopper's order is read or touched and on the
// worker's one-minute tick, and is idempotent and safe to run concurrently: each batch locks the due
// intents with SKIP LOCKED and moves them with a conditional update, so two runs never expire (or open
// a case for) the same intent twice. Top-ups go in batches; an order is its own transaction, because
// ending it also moves the order and releases its wallet hold and discount reservation.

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
 * Moves every due `open` top-up and order payment to `expired` and, in the same transaction, opens the
 * case it needs: `no_callback` for a current attempt that was redirected and never got a processable
 * callback, `unknown` for one whose verification started without a recorded outcome. A failed,
 * superseded or decided attempt gets none. An order also becomes `expired` (actor system), its current
 * attempt superseded and its wallet hold and discount reservation released. Optionally scoped to one
 * user, intent or order for the lazy call sites.
 */
export async function expireDueIntents(deps: { db: Db; now: () => Date }, scope: repository.ExpiryScope = {}): Promise<ExpirySummary> {
  const summary: ExpirySummary = { expired: 0, noCallbackCases: 0, unknownCases: 0 };
  // Batches until nothing due is left (or only what other runs hold); each batch is its own transaction.
  for (;;) {
    const at = deps.now();
    const batch = await deps.db.transaction(async (tx) => {
      const due = await repository.lockDueIntents(tx, at, VERIFICATION_GRACE_SECONDS, BATCH, scope, "wallet_topup");
      const expiredIds = await repository.expireIntents(tx, due.map((intent) => intent.id), at);
      let noCallback = 0;
      let unknown = 0;
      for (const candidate of await repository.unresolvedCurrentAttempts(tx, expiredIds)) {
        const reason = candidate.verificationStarted ? "unknown" : "no_callback";
        await raiseCaseAttention(tx, await repository.openExpiryCase(tx, { intentId: candidate.intentId, intentKind: "wallet_topup", attemptId: candidate.attemptId, amountToman: candidate.amountToman, reason }), candidate.provider);
        if (reason === "unknown") unknown += 1;
        else noCallback += 1;
      }
      return { fetched: due.length, expired: expiredIds.length, noCallback, unknown };
    });
    summary.expired += batch.expired;
    summary.noCallbackCases += batch.noCallback;
    summary.unknownCases += batch.unknown;
    if (batch.fetched < BATCH) break;
  }
  // Orders, one transaction each, until none is due (or only what other runs hold).
  for (;;) {
    const at = deps.now();
    const ended = await deps.db.transaction(async (tx) => {
      const [due] = await repository.lockDueIntents(tx, at, VERIFICATION_GRACE_SECONDS, 1, scope, "order");
      if (!due || !due.orderId) return null;
      if ((await repository.expireIntents(tx, [due.id], at)).length === 0) return null;
      return endPendingOrder(tx, { intent: { id: due.id, orderId: due.orderId, userId: due.userId }, to: "expired", actor: { type: "system" }, reason: "payment_deadline" });
    });
    if (!ended) return summary;
    summary.expired += 1;
    summary.noCallbackCases += ended.noCallbackCases;
    summary.unknownCases += ended.unknownCases;
  }
}
