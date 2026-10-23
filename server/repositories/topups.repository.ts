import { and, asc, count, eq, gt, gte, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { paymentAttempts, paymentIntents } from "../database/schema";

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

/** The previous current attempt stops being current first (the unique index allows one), marked superseded. */
export async function supersedeCurrent(db: Executor, intentId: string) {
  await db
    .update(paymentAttempts)
    .set({ status: "superseded", isCurrent: false })
    .where(and(eq(paymentAttempts.intentId, intentId), eq(paymentAttempts.isCurrent, true)));
}

export async function markRedirected(db: Executor, id: string, values: { authority: string; at: Date }) {
  await db.update(paymentAttempts).set({ status: "redirected", isCurrent: true, authority: values.authority, redirectedAt: values.at }).where(eq(paymentAttempts.id, id));
}

/** The provider could not start the payment: no authority, no redirect consumed; only a safe diagnostic is kept. */
export async function markFailed(db: Executor, id: string, diagnostic: string) {
  await db.update(paymentAttempts).set({ status: "failed", isCurrent: false, safeResponseCode: diagnostic }).where(eq(paymentAttempts.id, id));
}
