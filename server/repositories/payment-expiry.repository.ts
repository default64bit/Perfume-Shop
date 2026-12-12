import { and, asc, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { paymentAttempts, paymentIntents, paymentReconciliationCases } from "../database/schema";

export interface DueIntent {
  id: string;
  kind: "order" | "wallet_topup";
  userId: string;
  /** The order an `order` intent pays for. */
  orderId: string | null;
}

export interface ExpiryScope {
  userId?: string;
  intentId?: string;
  orderId?: string;
}

/**
 * Open intents of one kind past their deadline, locked for this transaction (`SKIP LOCKED`: one a
 * callback, a cancel or a concurrent run holds is picked up on the next run). Not due while the current
 * attempt's single verification was taken within the grace period and has no recorded outcome.
 */
export async function lockDueIntents(db: Executor, now: Date, graceSeconds: number, limit: number, scope: ExpiryScope, kind: DueIntent["kind"]): Promise<DueIntent[]> {
  const verifying = db
    .select({ one: sql`1` })
    .from(paymentAttempts)
    .where(
      and(
        eq(paymentAttempts.intentId, paymentIntents.id),
        eq(paymentAttempts.isCurrent, true),
        eq(paymentAttempts.status, "redirected"),
        isNotNull(paymentAttempts.verificationStartedAt),
        sql`${paymentAttempts.verificationStartedAt} > ${now.toISOString()}::timestamptz - make_interval(secs => ${graceSeconds})`,
      ),
    );
  return db
    .select({ id: paymentIntents.id, kind: paymentIntents.kind, userId: paymentIntents.userId, orderId: paymentIntents.orderId })
    .from(paymentIntents)
    .where(
      and(
        eq(paymentIntents.status, "open"),
        eq(paymentIntents.kind, kind),
        lte(paymentIntents.deadlineAt, now),
        sql`NOT EXISTS (${verifying})`,
        ...(scope.userId ? [eq(paymentIntents.userId, scope.userId)] : []),
        ...(scope.intentId ? [eq(paymentIntents.id, scope.intentId)] : []),
        ...(scope.orderId ? [eq(paymentIntents.orderId, scope.orderId)] : []),
      ),
    )
    .orderBy(asc(paymentIntents.deadlineAt))
    .limit(limit)
    .for("update", { skipLocked: true });
}

/** The conditional update: only an intent still open and past its deadline moves, so a rerun changes nothing. */
export async function expireIntents(db: Executor, ids: string[], now: Date): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .update(paymentIntents)
    .set({ status: "expired" })
    .where(and(inArray(paymentIntents.id, ids), eq(paymentIntents.status, "open"), lte(paymentIntents.deadlineAt, now)))
    .returning({ id: paymentIntents.id });
  return rows.map((row) => row.id);
}

export interface CaseCandidate {
  intentId: string;
  attemptId: string;
  provider: string;
  amountToman: number;
  /** The verification was taken and nothing was recorded. */
  verificationStarted: boolean;
}

/**
 * The current attempt of each expired intent that never reached an outcome: still `redirected`, with
 * either no processable callback at all or a verification taken and not recorded. An attempt that
 * failed, was superseded or has an outcome needs no case.
 */
export async function unresolvedCurrentAttempts(db: Executor, intentIds: string[]): Promise<CaseCandidate[]> {
  if (intentIds.length === 0) return [];
  const rows = await db
    .select({
      intentId: paymentAttempts.intentId,
      attemptId: paymentAttempts.id,
      provider: paymentAttempts.provider,
      amountToman: paymentAttempts.amountToman,
      verificationStarted: sql<boolean>`${paymentAttempts.verificationStartedAt} IS NOT NULL`,
    })
    .from(paymentAttempts)
    .where(
      and(
        inArray(paymentAttempts.intentId, intentIds),
        eq(paymentAttempts.isCurrent, true),
        eq(paymentAttempts.status, "redirected"),
        isNotNull(paymentAttempts.redirectedAt),
        // A callback that was recorded and not verified is a NOK (status failed), never `redirected`;
        // an OK on a not-yet-redirected attempt cannot exist. Both shapes of "no outcome" remain.
        sql`(${paymentAttempts.verificationStartedAt} IS NOT NULL OR ${paymentAttempts.callbackReceivedAt} IS NULL)`,
      ),
    );
  return rows;
}

/** One case per attempt: an attempt that already has one (any reason, open or resolved) keeps it. */
export async function openExpiryCase(
  db: Executor,
  values: { intentId: string; intentKind: "order" | "wallet_topup"; attemptId: string; amountToman: number; reason: "no_callback" | "unknown" },
): Promise<{ id: string; reason: "no_callback" | "unknown"; expectedAmountToman: number } | undefined> {
  const [row] = await db
    .insert(paymentReconciliationCases)
    .values({ paymentIntentId: values.intentId, paymentAttemptId: values.attemptId, intentKind: values.intentKind, expectedAmountToman: values.amountToman, reason: values.reason })
    .onConflictDoNothing({ target: paymentReconciliationCases.paymentAttemptId })
    .returning({ id: paymentReconciliationCases.id, reason: paymentReconciliationCases.reason, expectedAmountToman: paymentReconciliationCases.expectedAmountToman });
  return row as { id: string; reason: "no_callback" | "unknown"; expectedAmountToman: number } | undefined;
}
