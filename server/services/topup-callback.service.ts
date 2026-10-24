import { localizedPath } from "../../shared/utils/locale-path";
import type { Db, Executor } from "../database/types";
import type { PaymentProvider, PaymentResult } from "../payments/types";
import * as repository from "../repositories/payment-callbacks.repository";
import * as ledger from "../repositories/wallet-ledger.repository";
import { expireDueIntents } from "./payment-expiry.service";

// The server-owned payment callback for wallet top-ups (payments spec "Zarinpal uses hosted redirect,
// callback, then server verification"; wallet spec "The top-up lifecycle"). The query string is only a
// correlation signal: the attempt is found by its provider authority, and nothing is credited without
// the provider's own server-side verification matching intent, attempt, reference and amount.
//
// The flow has three steps so that no database lock is held across the network call and exactly one
// verification can ever happen per attempt:
//   1. under the intent's row lock, classify the callback and (for a current attempt reporting OK)
//      claim the single verification with a conditional update, then commit;
//   2. call the provider once, outside any transaction (never retried);
//   3. under the intent's row lock again, record the outcome and, only for a verified on-time success,
//      credit the wallet in the same commit that marks the attempt and the intent.
// A crash between 1 and 3 leaves a claimed attempt without an outcome: it is never re-verified (the
// expiry service gives it an `unknown` case).

export interface TopupCallbackDeps {
  db: Db;
  provider: PaymentProvider;
  now: () => Date;
  /** Told when recording an outcome fails after the single verification was taken (never with provider data). */
  onSettlementError?: (error: unknown, context: { intentId: string; attemptId: string }) => void;
}

/** Where the browser is sent next: the wallet page in the intent's locale, with the intent id when one was correlated. */
export interface CallbackRedirect {
  location: string;
}

const WALLET_PATH = "/profile/wallet";
const locationFor = (intentId: string | null, locale: "fa" | "en") =>
  intentId ? `${localizedPath(WALLET_PATH, locale)}?topup=${encodeURIComponent(intentId)}` : localizedPath(WALLET_PATH, locale);

/** A verified success is acceptable only when every identity the application expects matches. */
function isMatchedSuccess(result: PaymentResult, expected: { intentId: string; attemptId: string; authority: string; amountToman: number }): result is PaymentResult & { providerReference: string } {
  return (
    result.status === "succeeded" &&
    result.intentId === expected.intentId &&
    result.attemptId === expected.attemptId &&
    result.authority === expected.authority &&
    result.amountToman === expected.amountToman &&
    typeof result.providerReference === "string" &&
    result.providerReference.length > 0
  );
}

type Claim =
  | { kind: "done"; intentId: string | null; locale: "fa" | "en" }
  | { kind: "verify"; intent: repository.CallbackIntent; attempt: repository.CallbackAttempt; receivedAt: Date };

/** Step 1: classify the callback under the intent's lock and claim the single verification when one is due. */
async function classify(tx: Executor, deps: TopupCallbackDeps, callback: { authority: string; reported: "ok" | "nok" | "unknown" }): Promise<Claim> {
  const found = await repository.findAttemptByAuthority(tx, deps.provider.name, callback.authority);
  if (!found) return { kind: "done", intentId: null, locale: "fa" };
  const intent = await repository.lockIntent(tx, found.intentId);
  // Order payments are settled by the orders effort; this callback only handles wallet top-ups.
  if (!intent || intent.kind !== "wallet_topup") return { kind: "done", intentId: null, locale: "fa" };
  const done: Claim = { kind: "done", intentId: intent.id, locale: intent.locale };
  const attempt = (await repository.loadAttempt(tx, found.id))!; // re-read under the lock
  const at = deps.now();
  const caseFor = (reason: "superseded_success") =>
    repository.openCase(tx, { paymentIntentId: intent.id, paymentAttemptId: attempt.id, intentKind: intent.kind, expectedAmountToman: attempt.amountToman, reason });

  // A verification was already started for this attempt: a duplicate or parallel callback. The first
  // one owns the outcome, so nothing is verified, recorded or opened again.
  if (attempt.verificationStartedAt) return done;

  // Superseded by a newer redirect, or already failed by a NOK: recorded, never verified, never
  // settles. A success reported on it is somebody's money on a dead link, so it goes to manual
  // reconciliation.
  if (attempt.status === "superseded" || attempt.status === "failed" || attempt.status === "cancelled" || !attempt.isCurrent) {
    await repository.markCallbackReceived(tx, attempt.id, at);
    if (callback.reported === "ok") await caseFor("superseded_success");
    return done;
  }

  if (callback.reported === "unknown") return done; // not a processable callback: nothing is claimed or recorded

  if (callback.reported === "nok") {
    // The gateway reports a definitive failure: the attempt is failed, final and unverified. The
    // intent stays open for the remaining redirects.
    await repository.markCallbackReceived(tx, attempt.id, at);
    await repository.setAttemptOutcome(tx, attempt.id, { status: "failed", safeResponseCode: "provider_failed" });
    return done;
  }

  if (!(await repository.claimVerification(tx, attempt.id, at))) return done;
  return { kind: "verify", intent, attempt, receivedAt: at };
}

/** Step 3: record the verification's outcome; a verified on-time success credits the wallet in the same commit. */
async function settle(tx: Executor, deps: TopupCallbackDeps, claim: Extract<Claim, { kind: "verify" }>, result: PaymentResult): Promise<void> {
  const intent = (await repository.lockIntent(tx, claim.intent.id))!;
  const { attempt } = claim;
  const open = (reason: repository.ReconciliationReason) =>
    repository.openCase(tx, { paymentIntentId: intent.id, paymentAttemptId: attempt.id, intentKind: intent.kind, expectedAmountToman: attempt.amountToman, reason });
  const expected = { intentId: intent.id, attemptId: attempt.id, authority: attempt.authority!, amountToman: attempt.amountToman };

  if (result.status === "failed" || result.status === "cancelled") {
    // A definitive failure of this attempt. The intent stays open; a failed attempt never fails it.
    await repository.setAttemptOutcome(tx, attempt.id, { status: result.status === "failed" ? "failed" : "cancelled", safeResponseCode: result.diagnostic });
    return;
  }

  if (result.status === "succeeded") {
    if (!isMatchedSuccess(result, expected)) {
      // Said success but not for this payment or this amount: nothing is credited, a person looks.
      await repository.setAttemptOutcome(tx, attempt.id, { status: "unknown", safeResponseCode: result.amountToman !== expected.amountToman ? "amount_mismatch" : "unmatched" });
      await open(result.amountToman !== expected.amountToman ? "amount_mismatch" : "unknown");
      return;
    }
    if (await repository.referenceInUse(tx, deps.provider.name, result.providerReference, attempt.id)) {
      // A reference is never reused: the same provider transaction cannot pay twice.
      await repository.setAttemptOutcome(tx, attempt.id, { status: "unknown", safeResponseCode: "unmatched" });
      await open("duplicate_success");
      return;
    }
    const verifiedAt = deps.now();
    await repository.setAttemptSucceeded(tx, attempt.id, { providerReference: result.providerReference, at: verifiedAt });
    // Late means the callback arrived after the deadline (or the intent already ended): the receipt is
    // recorded and an admin decides; nothing is credited automatically.
    if (intent.status !== "open" || claim.receivedAt >= intent.deadlineAt) {
      await open("late_success");
      return;
    }
    const wallet = await ledger.lockOrCreateWallet(tx, intent.userId);
    const balanceAfter = wallet.postedBalanceToman + intent.amountToman;
    const credit = await ledger.insertLedgerEntry(tx, {
      walletAccountId: wallet.id,
      type: "topup_credit",
      amountToman: intent.amountToman,
      balanceAfterToman: balanceAfter,
      paymentIntentId: intent.id,
      idempotencyKey: `topup:${intent.id}`,
    });
    if (credit) await ledger.setPostedBalance(tx, wallet.id, balanceAfter);
    await repository.settleIntent(tx, intent.id);
    return;
  }

  // Unknown (code 101, an amount mismatch, a timeout, a bad body, any other answer): no credit, no
  // retry, a reconciliation case for a person with the provider's portal.
  await repository.setAttemptOutcome(tx, attempt.id, { status: "unknown", safeResponseCode: result.diagnostic });
  await open(result.diagnostic === "amount_mismatch" ? "amount_mismatch" : "unknown");
}

/**
 * Handles the browser's return from the gateway for a wallet top-up. It never throws for a provider
 * problem and always answers with where to send the shopper; the page then asks the server for the
 * outcome. Safe to deliver any number of times, even concurrently.
 */
export async function handleTopupCallback(query: Record<string, unknown>, deps: TopupCallbackDeps): Promise<CallbackRedirect> {
  const redirect = await processCallback(query, deps);
  // Lazily, after the callback was recorded (so a NOK or a taken verification never gets a no_callback
  // case): a top-up that is now due is expired before the shopper reads it.
  if (redirect.intentId) await expireDueIntents(deps, { intentId: redirect.intentId }).catch(() => undefined);
  return { location: redirect.location };
}

async function processCallback(query: Record<string, unknown>, deps: TopupCallbackDeps): Promise<CallbackRedirect & { intentId: string | null }> {
  const callback = deps.provider.parseCallback(query);
  if (!callback) return { location: locationFor(null, "fa"), intentId: null };

  const claim = await deps.db.transaction((tx) => classify(tx, deps, callback));
  if (claim.kind === "done") return { location: locationFor(claim.intentId, claim.locale), intentId: claim.intentId };

  // The one verification: outside any transaction, never retried. An adapter never throws, but if one
  // does the answer is simply unknown.
  let result: PaymentResult;
  try {
    result = await deps.provider.verify({ intentId: claim.intent.id, attemptId: claim.attempt.id, authority: claim.attempt.authority!, amountToman: claim.attempt.amountToman });
  } catch {
    result = { status: "unknown", provider: deps.provider.name, intentId: claim.intent.id, attemptId: claim.attempt.id, authority: claim.attempt.authority!, providerReference: null, amountToman: null, diagnostic: "provider_error" };
  }
  try {
    await deps.db.transaction((tx) => settle(tx, deps, claim, result));
  } catch (error) {
    // The verification is spent and must not be repeated. The shopper still lands on the wallet page,
    // which shows the top-up as not confirmed yet; the claimed attempt without an outcome becomes an
    // `unknown` case when the intent expires.
    deps.onSettlementError?.(error, { intentId: claim.intent.id, attemptId: claim.attempt.id });
  }
  return { location: locationFor(claim.intent.id, claim.intent.locale), intentId: claim.intent.id };
}
