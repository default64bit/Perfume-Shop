import { and, desc, eq, exists, gt, inArray, isNotNull, notInArray, or, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import {
  orders,
  paymentAttempts,
  paymentIntents,
  paymentReconciliationCases,
  walletAccounts,
  walletLedgerEntries,
} from "../database/schema";
import type { WalletLedgerType } from "../../shared/schemas/wallet";
import type { WalletCursorPosition } from "../utils/wallet-cursor";

/**
 * A top-up is "under review" while a case that leaves its outcome unknown is open: the provider's
 * answer was unknown, the amount did not match, or a verified payment arrived after the deadline.
 * The other reasons (no callback, a superseded or duplicate success) are tracked for the admin but
 * are not something the shopper is waiting on.
 */
export const UNDER_REVIEW_REASONS = ["unknown", "amount_mismatch", "late_success"] as const;

/** The two cached counters of the user's wallet, or null when no row exists (a read never creates one). */
export async function findCounters(db: Executor, userId: string) {
  const [row] = await db
    .select({ postedBalanceToman: walletAccounts.postedBalanceToman, heldTotalToman: walletAccounts.heldTotalToman })
    .from(walletAccounts)
    .where(eq(walletAccounts.userId, userId))
    .limit(1);
  return row ?? null;
}

export interface PendingTopupRow {
  id: string;
  amountToman: number;
  deadlineAt: Date;
  underReview: boolean;
  redirectCount: number;
  /** The gateway fixed by the first recorded attempt, or null before any attempt exists. */
  provider: string | null;
  /** The current attempt's single verification is taken and its payment has not definitively failed. */
  verifying: boolean;
}

// Few rows can qualify (three open top-ups at most plus those under review); the bound is a guard.
const PENDING_LIMIT = 50;

/**
 * The user's top-ups that are still open or under review, newest first. An open top-up counts only
 * while its deadline is in the future; failed, cancelled, expired and settled ones are not pending.
 */
export async function pendingTopups(db: Executor, userId: string, now: Date): Promise<PendingTopupRow[]> {
  const openCase = db
    .select({ one: sql`1` })
    .from(paymentReconciliationCases)
    .where(
      and(
        eq(paymentReconciliationCases.paymentIntentId, paymentIntents.id),
        eq(paymentReconciliationCases.status, "open"),
        inArray(paymentReconciliationCases.reason, [...UNDER_REVIEW_REASONS]),
      ),
    );
  const verifying = db
    .select({ one: sql`1` })
    .from(paymentAttempts)
    .where(
      and(
        eq(paymentAttempts.intentId, paymentIntents.id),
        eq(paymentAttempts.isCurrent, true),
        isNotNull(paymentAttempts.verificationStartedAt),
        notInArray(paymentAttempts.status, ["failed", "cancelled"]),
      ),
    );
  const rows = await db
    .select({
      id: paymentIntents.id,
      amountToman: paymentIntents.amountToman,
      deadlineAt: paymentIntents.deadlineAt,
      underReview: sql<boolean>`${exists(openCase)}`,
      redirectCount: paymentIntents.redirectCount,
      provider: sql<string | null>`(SELECT ${paymentAttempts.provider} FROM ${paymentAttempts} WHERE ${paymentAttempts.intentId} = ${paymentIntents.id} AND ${paymentAttempts.sequence} = 1 LIMIT 1)`,
      verifying: sql<boolean>`${exists(verifying)}`,
    })
    .from(paymentIntents)
    .where(
      and(
        eq(paymentIntents.userId, userId),
        eq(paymentIntents.kind, "wallet_topup"),
        or(exists(openCase), and(eq(paymentIntents.status, "open"), gt(paymentIntents.deadlineAt, now))),
      ),
    )
    .orderBy(desc(paymentIntents.createdAt), desc(paymentIntents.id))
    .limit(PENDING_LIMIT);
  return rows;
}

export interface LedgerRow {
  id: string;
  type: WalletLedgerType;
  amountToman: number;
  createdAt: Date;
  /** The key the cursor continues from: microsecond-precise ISO text. */
  createdAtKey: string;
  orderId: string | null;
  orderNumber: number | null;
  reason: string | null;
}

const timestampText = (value: unknown) => sql<string>`to_char(${value} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/**
 * Posted ledger entries of the user's wallet, newest first, strictly after the cursor position on
 * `(created_at, id)`. Returns up to `limit` rows. Only the entry's own columns and the linked order's
 * number are read: never the actor, the idempotency key or the balance-after.
 */
export async function ledgerPage(db: Executor, userId: string, after: WalletCursorPosition | null, limit: number): Promise<LedgerRow[]> {
  const rows = await db
    .select({
      id: walletLedgerEntries.id,
      type: walletLedgerEntries.type,
      amountToman: walletLedgerEntries.amountToman,
      createdAt: walletLedgerEntries.createdAt,
      createdAtKey: timestampText(walletLedgerEntries.createdAt),
      orderId: walletLedgerEntries.orderId,
      orderNumber: orders.orderNumber,
      // The written reason is shown for an adjustment only.
      reason: sql<string | null>`CASE WHEN ${walletLedgerEntries.type} = 'adjustment' THEN ${walletLedgerEntries.reason} END`,
    })
    .from(walletLedgerEntries)
    .innerJoin(walletAccounts, eq(walletAccounts.id, walletLedgerEntries.walletAccountId))
    .leftJoin(orders, eq(orders.id, walletLedgerEntries.orderId))
    .where(
      and(
        eq(walletAccounts.userId, userId),
        after ? sql`(${walletLedgerEntries.createdAt}, ${walletLedgerEntries.id}) < (${after.createdAt}::timestamptz, ${after.id}::uuid)` : undefined,
      ),
    )
    .orderBy(desc(walletLedgerEntries.createdAt), desc(walletLedgerEntries.id))
    .limit(limit);
  return rows.map((row) => ({ ...row, orderNumber: row.orderNumber === null ? null : Number(row.orderNumber) }));
}
