import { and, eq, isNull, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { paymentAttempts, paymentIntents, paymentReconciliationCases, walletAccounts, walletLedgerEntries } from "../database/schema";
import type { RECONCILIATION_REASONS } from "../../shared/constants/database-enums";

export type ReconciliationReason = (typeof RECONCILIATION_REASONS)[number];

export interface CallbackIntent {
  id: string;
  userId: string;
  kind: "order" | "wallet_topup";
  amountToman: number;
  locale: "fa" | "en";
  status: "open" | "settled" | "expired" | "cancelled";
  deadlineAt: Date;
}

export interface CallbackAttempt {
  id: string;
  intentId: string;
  provider: string;
  sequence: number;
  status: string;
  isCurrent: boolean;
  authority: string | null;
  amountToman: number;
  callbackReceivedAt: Date | null;
  verificationStartedAt: Date | null;
}

const intentColumns = {
  id: paymentIntents.id,
  userId: paymentIntents.userId,
  kind: paymentIntents.kind,
  amountToman: paymentIntents.amountToman,
  locale: paymentIntents.locale,
  status: paymentIntents.status,
  deadlineAt: paymentIntents.deadlineAt,
};

const attemptColumns = {
  id: paymentAttempts.id,
  intentId: paymentAttempts.intentId,
  provider: paymentAttempts.provider,
  sequence: paymentAttempts.sequence,
  status: paymentAttempts.status,
  isCurrent: paymentAttempts.isCurrent,
  authority: paymentAttempts.authority,
  amountToman: paymentAttempts.amountToman,
  callbackReceivedAt: paymentAttempts.callbackReceivedAt,
  verificationStartedAt: paymentAttempts.verificationStartedAt,
};

/** The attempt a provider authority was issued for: the only way a callback is correlated (never a query-string id). */
export async function findAttemptByAuthority(db: Executor, provider: string, authority: string): Promise<CallbackAttempt | null> {
  const [row] = await db
    .select(attemptColumns)
    .from(paymentAttempts)
    .where(and(eq(paymentAttempts.provider, provider), eq(paymentAttempts.authority, authority)))
    .limit(1);
  return row ?? null;
}

/** The intent, locked for the rest of the transaction: callbacks, continue requests and settlement serialize on it. */
export async function lockIntent(db: Executor, id: string): Promise<CallbackIntent | null> {
  const [row] = await db.select(intentColumns).from(paymentIntents).where(eq(paymentIntents.id, id)).for("update").limit(1);
  return row ?? null;
}

export async function loadAttempt(db: Executor, id: string): Promise<CallbackAttempt | null> {
  const [row] = await db.select(attemptColumns).from(paymentAttempts).where(eq(paymentAttempts.id, id)).limit(1);
  return row ?? null;
}

/**
 * Takes the one verification of an attempt. The conditional update is the guarantee: only a current,
 * redirected attempt whose verification has not started can be claimed, and only once, so a duplicate
 * or parallel callback finds nothing to claim and never verifies again.
 */
export async function claimVerification(db: Executor, attemptId: string, at: Date): Promise<boolean> {
  const rows = await db
    .update(paymentAttempts)
    .set({ callbackReceivedAt: at, verificationStartedAt: at })
    .where(
      and(
        eq(paymentAttempts.id, attemptId),
        eq(paymentAttempts.status, "redirected"),
        eq(paymentAttempts.isCurrent, true),
        isNull(paymentAttempts.verificationStartedAt),
      ),
    )
    .returning({ id: paymentAttempts.id });
  return rows.length > 0;
}

/** Records that a callback reached an attempt (the first one only). */
export async function markCallbackReceived(db: Executor, attemptId: string, at: Date) {
  await db
    .update(paymentAttempts)
    .set({ callbackReceivedAt: at })
    .where(and(eq(paymentAttempts.id, attemptId), isNull(paymentAttempts.callbackReceivedAt)));
}

/** A definitive failure or an unresolved answer for an attempt; the safe code is the only provider detail kept. */
export async function setAttemptOutcome(db: Executor, attemptId: string, values: { status: "failed" | "cancelled" | "unknown"; safeResponseCode: string }) {
  await db.update(paymentAttempts).set(values).where(eq(paymentAttempts.id, attemptId));
}

/** True when another attempt of the provider already carries this reference (a reference is never reused). */
export async function referenceInUse(db: Executor, provider: string, reference: string, exceptAttemptId: string): Promise<boolean> {
  const rows = await db
    .select({ id: paymentAttempts.id })
    .from(paymentAttempts)
    .where(and(eq(paymentAttempts.provider, provider), eq(paymentAttempts.providerReference, reference), sql`${paymentAttempts.id} <> ${exceptAttemptId}`))
    .limit(1);
  return rows.length > 0;
}

export async function setAttemptSucceeded(db: Executor, attemptId: string, values: { providerReference: string; at: Date }) {
  await db
    .update(paymentAttempts)
    .set({ status: "succeeded", providerReference: values.providerReference, verifiedAt: values.at, safeResponseCode: "verified" })
    .where(eq(paymentAttempts.id, attemptId));
}

export async function settleIntent(db: Executor, intentId: string) {
  await db.update(paymentIntents).set({ status: "settled" }).where(eq(paymentIntents.id, intentId));
}

/**
 * Opens the one reconciliation case an attempt can have. An attempt the expiry service already
 * gave a `no_callback` or `unknown` case is upgraded to the more specific reason while the case is
 * still open (a verification that finishes after the expiry's crash-window case, for instance);
 * any other existing case is left exactly as it is (a case is never reopened or overwritten).
 */
export async function openCase(
  db: Executor,
  values: { paymentIntentId: string; paymentAttemptId: string; intentKind: "order" | "wallet_topup"; expectedAmountToman: number; reason: ReconciliationReason },
) {
  await db
    .insert(paymentReconciliationCases)
    .values(values)
    .onConflictDoUpdate({
      target: paymentReconciliationCases.paymentAttemptId,
      set: { reason: values.reason },
      setWhere: sql`${paymentReconciliationCases.status} = 'open' AND ${paymentReconciliationCases.reason} IN ('no_callback', 'unknown')`,
    });
}

/** The user's wallet row, locked; created first when the user has none (a top-up is the first thing that needs one). */
export async function lockOrCreateWallet(db: Executor, userId: string): Promise<{ id: string; postedBalanceToman: number }> {
  await db.insert(walletAccounts).values({ userId }).onConflictDoNothing({ target: walletAccounts.userId });
  const [row] = await db
    .select({ id: walletAccounts.id, postedBalanceToman: walletAccounts.postedBalanceToman })
    .from(walletAccounts)
    .where(eq(walletAccounts.userId, userId))
    .for("update")
    .limit(1);
  return row!;
}

/** The one credit of a verified top-up; false when the idempotency key (or the intent's credit) already exists. */
export async function insertTopupCredit(
  db: Executor,
  values: { walletAccountId: string; paymentIntentId: string; amountToman: number; balanceAfterToman: number },
): Promise<boolean> {
  const rows = await db
    .insert(walletLedgerEntries)
    .values({ ...values, type: "topup_credit", idempotencyKey: `topup:${values.paymentIntentId}` })
    .onConflictDoNothing()
    .returning({ id: walletLedgerEntries.id });
  return rows.length > 0;
}

export async function setPostedBalance(db: Executor, walletAccountId: string, postedBalanceToman: number) {
  await db.update(walletAccounts).set({ postedBalanceToman }).where(eq(walletAccounts.id, walletAccountId));
}
