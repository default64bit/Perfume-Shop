import { and, asc, count, eq, exists, gt, gte, inArray, isNotNull, notInArray, sql } from "drizzle-orm";
import { UNDER_REVIEW_REASONS } from "./wallet.repository";
import type { Executor } from "../database/types";
import { paymentAttempts, paymentIntents, paymentReconciliationCases } from "../database/schema";

export interface IntentRow {
  id: string;
  userId: string;
  amountToman: number;
  locale: "fa" | "en";
  status: "open" | "settled" | "expired" | "cancelled";
  redirectCount: number;
  createdAt: Date;
  deadlineAt: Date;
}

export interface AttemptRow {
  id: string;
  sequence: number;
  provider: string;
  status: string;
  isCurrent: boolean;
  authority: string | null;
}

const intentColumns = {
  id: paymentIntents.id,
  userId: paymentIntents.userId,
  amountToman: paymentIntents.amountToman,
  locale: paymentIntents.locale,
  status: paymentIntents.status,
  redirectCount: paymentIntents.redirectCount,
  createdAt: paymentIntents.createdAt,
  deadlineAt: paymentIntents.deadlineAt,
};

/** Serializes one user's top-up creations for the rest of the transaction (the open cap and the hourly cap). */
export async function lockUserTopups(db: Executor, userId: string) {
  await db.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`topups:${userId}`}, 0))`);
}

/** The user's top-ups that are still open: status `open` with a deadline in the future (a passed one is treated as expired). */
export async function countOpen(db: Executor, userId: string, now: Date): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(paymentIntents)
    .where(and(eq(paymentIntents.userId, userId), eq(paymentIntents.kind, "wallet_topup"), eq(paymentIntents.status, "open"), gt(paymentIntents.deadlineAt, now)));
  return row?.n ?? 0;
}

/** When the user's top-ups of the last window were created, oldest first (whatever became of them). */
export async function creationTimesSince(db: Executor, userId: string, since: Date): Promise<Date[]> {
  const rows = await db
    .select({ createdAt: paymentIntents.createdAt })
    .from(paymentIntents)
    .where(and(eq(paymentIntents.userId, userId), eq(paymentIntents.kind, "wallet_topup"), gte(paymentIntents.createdAt, since)))
    .orderBy(asc(paymentIntents.createdAt));
  return rows.map((row) => row.createdAt);
}

export async function insertIntent(
  db: Executor,
  values: { userId: string; amountToman: number; locale: "fa" | "en"; createdAt: Date; deadlineAt: Date },
): Promise<IntentRow> {
  const [row] = await db.insert(paymentIntents).values({ kind: "wallet_topup", ...values }).returning(intentColumns);
  return row!;
}

/** The user's own top-up, locked for the rest of the transaction; another user's id, or an order's, reads as absent. */
export async function lockOwnedTopup(db: Executor, userId: string, id: string): Promise<IntentRow | null> {
  const [row] = await db
    .select(intentColumns)
    .from(paymentIntents)
    .where(and(eq(paymentIntents.id, id), eq(paymentIntents.userId, userId), eq(paymentIntents.kind, "wallet_topup")))
    .for("update")
    .limit(1);
  return row ?? null;
}

export async function setRedirects(db: Executor, id: string, values: { redirectCount: number; deadlineAt: Date }) {
  await db.update(paymentIntents).set(values).where(eq(paymentIntents.id, id));
}

export async function cancelIntent(db: Executor, id: string) {
  await db.update(paymentIntents).set({ status: "cancelled" }).where(eq(paymentIntents.id, id));
}

const attemptColumns = {
  id: paymentAttempts.id,
  sequence: paymentAttempts.sequence,
  provider: paymentAttempts.provider,
  status: paymentAttempts.status,
  isCurrent: paymentAttempts.isCurrent,
  authority: paymentAttempts.authority,
};

export async function findAttemptBySequence(db: Executor, intentId: string, sequence: number): Promise<AttemptRow | null> {
  const [row] = await db
    .select(attemptColumns)
    .from(paymentAttempts)
    .where(and(eq(paymentAttempts.intentId, intentId), eq(paymentAttempts.sequence, sequence)))
    .limit(1);
  return row ?? null;
}

/** A new attempt, not yet current: it becomes current only once the provider has issued an authority. */
export async function insertAttempt(
  db: Executor,
  values: { intentId: string; provider: string; sequence: number; idempotencyKey: string; amountToman: number },
): Promise<AttemptRow> {
  const [row] = await db.insert(paymentAttempts).values({ ...values, status: "created", isCurrent: false }).returning(attemptColumns);
  return row!;
}

/** A failed try at this redirect number is tried again in place: it carries no authority and no money. */
export async function reopenFailedAttempt(db: Executor, id: string) {
  await db.update(paymentAttempts).set({ status: "created", safeResponseCode: null }).where(eq(paymentAttempts.id, id));
}

/**
 * The previous current attempt stops being current first (the unique index allows one). A redirected
 * one is marked superseded; one that already ended (a NOK or a definitive failure) keeps its own
 * status, and a late OK on either is handled as a stale success.
 */
export async function supersedeCurrent(db: Executor, intentId: string) {
  await db
    .update(paymentAttempts)
    .set({ status: sql`CASE WHEN ${paymentAttempts.status} = 'redirected' THEN 'superseded'::payment_attempt_status ELSE ${paymentAttempts.status} END`, isCurrent: false })
    .where(and(eq(paymentAttempts.intentId, intentId), eq(paymentAttempts.isCurrent, true)));
}

/**
 * True while the current attempt's single verification is taken and its payment is not definitively
 * failed: in flight, unknown or succeeded. A new redirect then could pay twice, so none is allowed.
 */
export async function hasVerificationInProgress(db: Executor, intentId: string): Promise<boolean> {
  const rows = await db
    .select({ id: paymentAttempts.id })
    .from(paymentAttempts)
    .where(
      and(
        eq(paymentAttempts.intentId, intentId),
        eq(paymentAttempts.isCurrent, true),
        isNotNull(paymentAttempts.verificationStartedAt),
        notInArray(paymentAttempts.status, ["failed", "cancelled"]),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/**
 * True while the current attempt's single verification is taken and nothing was recorded for it (still
 * `redirected`): a payment may be settling this very moment, so the order cannot be cancelled. An attempt
 * with any recorded outcome, `unknown` included, is not in flight.
 */
export async function hasVerificationAwaitingOutcome(db: Executor, intentId: string): Promise<boolean> {
  const rows = await db
    .select({ id: paymentAttempts.id })
    .from(paymentAttempts)
    .where(and(eq(paymentAttempts.intentId, intentId), eq(paymentAttempts.isCurrent, true), eq(paymentAttempts.status, "redirected"), isNotNull(paymentAttempts.verificationStartedAt)))
    .limit(1);
  return rows.length > 0;
}

export async function markRedirected(db: Executor, id: string, values: { authority: string; at: Date }) {
  await db.update(paymentAttempts).set({ status: "redirected", isCurrent: true, authority: values.authority, redirectedAt: values.at }).where(eq(paymentAttempts.id, id));
}

/** The provider could not start the payment: no authority, no redirect consumed; only a safe diagnostic is kept. */
export async function markFailed(db: Executor, id: string, diagnostic: string) {
  await db.update(paymentAttempts).set({ status: "failed", isCurrent: false, safeResponseCode: diagnostic }).where(eq(paymentAttempts.id, id));
}

export interface TopupState {
  id: string;
  amountToman: number;
  status: IntentRow["status"];
  deadlineAt: Date;
  /** The current attempt's status, or null when it has none. */
  currentAttemptStatus: string | null;
  /** Whether the current attempt's single verification has been taken. */
  currentAttemptClaimed: boolean;
  /** An open case leaves the outcome unknown (unknown, amount mismatch). */
  underReview: boolean;
  /** An open case records a payment verified after the time limit. */
  late: boolean;
  /** An open case records a success on a link a newer redirect replaced. */
  replaced: boolean;
}

const openCase = (db: Executor, intentColumn: typeof paymentIntents.id, reasons: readonly string[]) =>
  db
    .select({ one: sql`1` })
    .from(paymentReconciliationCases)
    .where(
      and(
        eq(paymentReconciliationCases.paymentIntentId, intentColumn),
        eq(paymentReconciliationCases.status, "open"),
        inArray(paymentReconciliationCases.reason, [...reasons] as (typeof paymentReconciliationCases.reason.enumValues)[number][]),
      ),
    );

/** What the owner's top-up looks like right now; another user's id, or an order's, reads as absent. */
export async function readOwnedTopup(db: Executor, userId: string, id: string): Promise<TopupState | null> {
  const [row] = await db
    .select({
      id: paymentIntents.id,
      amountToman: paymentIntents.amountToman,
      status: paymentIntents.status,
      deadlineAt: paymentIntents.deadlineAt,
      underReview: sql<boolean>`${exists(openCase(db, paymentIntents.id, UNDER_REVIEW_REASONS.filter((reason) => reason !== "late_success")))}`,
      late: sql<boolean>`${exists(openCase(db, paymentIntents.id, ["late_success"]))}`,
      replaced: sql<boolean>`${exists(openCase(db, paymentIntents.id, ["superseded_success"]))}`,
    })
    .from(paymentIntents)
    .where(and(eq(paymentIntents.id, id), eq(paymentIntents.userId, userId), eq(paymentIntents.kind, "wallet_topup")))
    .limit(1);
  if (!row) return null;
  const [current] = await db
    .select({ status: paymentAttempts.status, claimed: sql<boolean>`${paymentAttempts.verificationStartedAt} IS NOT NULL` })
    .from(paymentAttempts)
    .where(and(eq(paymentAttempts.intentId, id), eq(paymentAttempts.isCurrent, true)))
    .limit(1);
  return { ...row, currentAttemptStatus: current?.status ?? null, currentAttemptClaimed: current?.claimed ?? false };
}
