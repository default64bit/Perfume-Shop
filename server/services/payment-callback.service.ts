import { localizedPath } from "../../shared/utils/locale-path";
import type { Db, Tx } from "../database/types";
import type { PaymentProvider, PaymentResult } from "../payments/types";
import * as repository from "../repositories/payment-callbacks.repository";
import * as settlement from "../repositories/order-settlement.repository";
import * as ledger from "../repositories/wallet-ledger.repository";
import { recordNotificationEvent } from "./notification-events.service";
import { transitionOrder } from "./order-transitions.service";
import { expireDueIntents } from "./payment-expiry.service";
import { raiseCaseAttention } from "./reconciliation-attention.service";

// The server-owned payment callback for wallet top-ups and order payments (payments spec "Zarinpal uses
// hosted redirect, callback, then server verification", "Order payment flow"; wallet spec "The top-up
// lifecycle"). The query string is only a correlation signal: the attempt is found by its provider
// authority, and nothing is credited or settled without the provider's own server-side verification
// matching intent, attempt, reference and amount.
//
// The flow has three steps so that no database lock is held across the network call and exactly one
// verification can ever happen per attempt:
//   1. under the intent's row lock, classify the callback and (for a current attempt reporting OK)
//      claim the single verification with a conditional update, then commit;
//   2. call the provider once, outside any transaction (never retried);
//   3. under the intent's row lock again, record the outcome and, only for a verified on-time success,
//      credit the wallet (a top-up) or settle the order (consume the hold into one `order_debit`, consume
//      the discount reservation, move the order to `paid`, write the paid notifications) in the same commit
//      that marks the attempt and the intent.
// A crash between 1 and 3 leaves a claimed attempt without an outcome: it is never re-verified (the
// expiry service gives it an `unknown` case).

export type CallbackProvider = Pick<PaymentProvider, "name" | "parseCallback"> & Partial<Pick<PaymentProvider, "verify" | "capabilities">>;

export interface TopupCallbackDeps {
  db: Db;
  provider: CallbackProvider;
  now: () => Date;
  /** Told when recording an outcome fails after the single verification was taken (never with provider data). */
  onSettlementError?: (error: unknown, context: { intentId: string; attemptId: string }) => void;
}

/** Where the browser is sent next: the wallet page (top-up) or the order's result page, in the intent's locale. */
export interface CallbackRedirect {
  location: string;
}

const WALLET_PATH = "/profile/wallet";
/** The wallet page with the top-up's id, or the order's result page; with nothing correlated, the wallet page. */
const locationFor = (intent: repository.CallbackIntent | null) => {
  if (!intent) return localizedPath(WALLET_PATH, "fa");
  if (intent.kind === "order" && intent.orderId) return localizedPath(`/checkout/result/${intent.orderId}`, intent.locale);
  return `${localizedPath(WALLET_PATH, intent.locale)}?topup=${encodeURIComponent(intent.id)}`;
};

/** A verified success is acceptable only when every identity the application expects matches. */
function isMatchedSuccess(result: PaymentResult, expected: { provider: string; intentId: string; attemptId: string; authority: string; amountToman: number }): result is PaymentResult & { providerReference: string } {
  return (
    result.status === "succeeded" &&
    result.provider === expected.provider &&
    result.intentId === expected.intentId &&
    result.attemptId === expected.attemptId &&
    result.authority === expected.authority &&
    result.amountToman === expected.amountToman &&
    typeof result.providerReference === "string" &&
    result.providerReference.length > 0
  );
}

type Claim =
  | { kind: "done"; intent: repository.CallbackIntent | null }
  | { kind: "verify"; intent: repository.CallbackIntent; attempt: repository.CallbackAttempt; receivedAt: Date };

/** Step 1: classify the callback under the intent's lock and claim the single verification when one is due. */
async function classify(tx: Tx, deps: TopupCallbackDeps, callback: { authority: string; reported: "ok" | "nok" | "unknown"; attemptId?: string }): Promise<Claim> {
  const found = await repository.findAttemptByAuthority(tx, deps.provider.name, callback.authority);
  if (!found || (callback.attemptId && found.id !== callback.attemptId)) return { kind: "done", intent: null };
  const intent = await repository.lockIntent(tx, found.intentId);
  if (!intent) return { kind: "done", intent: null };
  const done: Claim = { kind: "done", intent };
  const attempt = (await repository.loadAttempt(tx, found.id))!; // re-read under the lock
  const at = deps.now();
  const caseFor = (reason: "superseded_success" | "unknown") =>
    repository.openCase(tx, { paymentIntentId: intent.id, paymentAttemptId: attempt.id, intentKind: intent.kind, expectedAmountToman: attempt.amountToman, reason }).then((opened) => raiseCaseAttention(tx, opened, attempt.provider));

  // A verification was already started for this attempt: a duplicate or parallel callback. The first
  // one owns the outcome, so nothing is verified again. If a later success signal arrives after an
  // early failed/cancelled outcome, open/retain an individual reconciliation case without a second call.
  if (attempt.verificationStartedAt) {
    if (callback.reported === "ok" && (attempt.status === "failed" || attempt.status === "cancelled")) {
      await caseFor("unknown");
    }
    return done;
  }

  // Superseded by a newer redirect, or already failed by a NOK: recorded, never verified, never
  // settles. A success reported on it is somebody's money on a dead link, so it goes to manual
  // reconciliation.
  // An order's payment that reached us at or after its deadline (or once it ended) is never verified either:
  // a reported success is recorded for manual reconciliation.
  const orderEnded = intent.kind === "order" && (intent.status !== "open" || at >= intent.deadlineAt);
  if (attempt.status === "superseded" || attempt.status === "failed" || attempt.status === "cancelled" || !attempt.isCurrent || orderEnded) {
    await repository.markCallbackReceived(tx, attempt.id, at);
    if (callback.reported === "ok") await caseFor(deps.provider.verify ? "superseded_success" : "unknown");
    return done;
  }

  if (callback.reported === "unknown") return done; // not a processable callback: nothing is claimed or recorded

  if (!deps.provider.verify) {
    if (await repository.claimVerification(tx, attempt.id, at)) {
      await repository.setAttemptOutcome(tx, attempt.id, { status: "unknown", safeResponseCode: "provider_error" });
      await caseFor("unknown");
    }
    return done;
  }

  if (callback.reported === "nok" && !deps.provider.capabilities?.verifyOnFailure) {
    // Zarinpal reports a definitive failure on NOK: the attempt is failed, final and unverified.
    // Gateways with unsigned failure signals (`verifyOnFailure: true`, e.g. Zibal) proceed to claim one verification.
    await repository.markCallbackReceived(tx, attempt.id, at);
    await repository.setAttemptOutcome(tx, attempt.id, { status: "failed", safeResponseCode: "provider_failed" });
    return done;
  }

  if (!(await repository.claimVerification(tx, attempt.id, at))) return done;
  return { kind: "verify", intent, attempt, receivedAt: at };
}

/** Step 3: record the verification's outcome; a verified on-time success credits the wallet in the same commit. */
async function settle(tx: Tx, deps: TopupCallbackDeps, claim: Extract<Claim, { kind: "verify" }>, result: PaymentResult): Promise<void> {
  const intent = (await repository.lockIntent(tx, claim.intent.id))!;
  const { attempt } = claim;
  const open = (reason: repository.ReconciliationReason) =>
    repository.openCase(tx, { paymentIntentId: intent.id, paymentAttemptId: attempt.id, intentKind: intent.kind, expectedAmountToman: attempt.amountToman, reason }).then((opened) => raiseCaseAttention(tx, opened, attempt.provider));
  const expected = { provider: attempt.provider, intentId: intent.id, attemptId: attempt.id, authority: attempt.authority!, amountToman: attempt.amountToman };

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
    if (intent.kind === "order") {
      // A verified, on-time payment of an order: one settlement transaction, or (if the order is no
      // longer waiting) a receipt for an admin.
      if (!(await settleOrder(tx, intent, claim.receivedAt))) await open("late_success");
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
 * Settles the order a verified, on-time payment belongs to, under the intent's lock (held by the caller):
 * the wallet hold becomes one `order_debit` (an order paid only at the bank has none), the discount
 * reservation is consumed, the intent settled, the order moves to `paid` with `paid_at` (history actor
 * `system`) and the paid SMS and attention rows are written. False, with nothing changed, when the order
 * is no longer `pending_payment`.
 */
async function settleOrder(tx: Tx, intent: repository.CallbackIntent, at: Date): Promise<boolean> {
  const orderId = intent.orderId!;
  const order = await settlement.lockSettlableOrder(tx, orderId);
  if (!order || order.state !== "pending_payment") return false;
  const hold = await ledger.lockActiveHold(tx, orderId);
  if (hold) {
    const wallet = (await ledger.lockWallet(tx, intent.userId))!;
    const balanceAfter = wallet.postedBalanceToman - hold.amountToman;
    const debit = await ledger.insertLedgerEntry(tx, { walletAccountId: wallet.id, type: "order_debit", amountToman: -hold.amountToman, balanceAfterToman: balanceAfter, orderId, idempotencyKey: `order:${orderId}` });
    if (!debit) throw new Error("An order is debited once");
    // The held total drops first: the database keeps posted >= held, and the debit lowers posted.
    await ledger.setHeldTotal(tx, wallet.id, wallet.heldTotalToman - hold.amountToman);
    await ledger.setPostedBalance(tx, wallet.id, balanceAfter);
    await ledger.consumeHold(tx, hold.id);
  }
  await settlement.consumeReservation(tx, orderId);
  await repository.settleIntent(tx, intent.id);
  await transitionOrder(tx, { orderId, to: "paid", actor: { type: "system" }, reason: "gateway", now: at });
  await recordNotificationEvent(tx, { kind: "sms", event: "order.paid", subject: { orderId }, order: { id: orderId, locale: order.checkoutLocale, phone: order.purchaserPhone }, values: { number: order.orderNumber, total: order.payableTotalToman } });
  await recordNotificationEvent(tx, { kind: "attention", type: "order.awaiting_processing", ids: { orderId }, tokens: { orderNumber: order.orderNumber, amount: order.payableTotalToman } });
  return true;
}

/**
 * Handles the browser's return from the gateway for a wallet top-up or an order payment. It never throws
 * for a provider problem and always answers with where to send the shopper; the page then asks the server
 * for the outcome. Safe to deliver any number of times, even concurrently.
 */
export function handleGatewayReturn(name: string | undefined, query: Record<string, unknown>, deps: Omit<TopupCallbackDeps, "provider"> & {
  resolveProvider: (name: string) => CallbackProvider | null;
}): Promise<CallbackRedirect> {
  const provider = name ? deps.resolveProvider(name) : null;
  if (!provider || provider.name !== name) return Promise.resolve({ location: locationFor(null) });
  return handlePaymentCallback(query, { ...deps, provider });
}

export async function handlePaymentCallback(query: Record<string, unknown>, deps: TopupCallbackDeps): Promise<CallbackRedirect> {
  const redirect = await processCallback(query, deps);
  // Lazily, after the callback was recorded (so a NOK or a taken verification never gets a no_callback
  // case): a top-up that is now due is expired before the shopper reads it.
  if (redirect.intentId) await expireDueIntents(deps, { intentId: redirect.intentId }).catch(() => undefined);
  return { location: redirect.location };
}

async function processCallback(query: Record<string, unknown>, deps: TopupCallbackDeps): Promise<CallbackRedirect & { intentId: string | null }> {
  const callback = deps.provider.parseCallback(query);
  if (!callback) return { location: locationFor(null), intentId: null };

  const claim = await deps.db.transaction((tx) => classify(tx, deps, callback));
  if (claim.kind === "done") return { location: locationFor(claim.intent), intentId: claim.intent?.id ?? null };
  const verify = deps.provider.verify;
  if (!verify) throw new Error("Verification requires an available payment provider");

  // The one verification: outside any transaction, never retried. An adapter never throws, but if one
  // does the answer is simply unknown.
  let result: PaymentResult;
  try {
    result = await verify.call(deps.provider, { intentId: claim.intent.id, attemptId: claim.attempt.id, authority: claim.attempt.authority!, amountToman: claim.attempt.amountToman });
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
  return { location: locationFor(claim.intent), intentId: claim.intent.id };
}
