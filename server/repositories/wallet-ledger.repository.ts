import { and, eq, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { users, walletAccounts, walletHolds, walletLedgerEntries } from "../database/schema";

// The one place that serialises and writes a wallet's money: the row lock, the immutable ledger
// entry and the cached posted balance. Top-up settlement, admin adjustments and (later) holds and
// order payment all take the same wallet row lock first, so their counters never diverge.

export interface LockedWallet {
  id: string;
  postedBalanceToman: number;
  heldTotalToman: number;
}

const walletColumns = { id: walletAccounts.id, postedBalanceToman: walletAccounts.postedBalanceToman, heldTotalToman: walletAccounts.heldTotalToman };

/** The user's wallet row, locked; undefined when the user has none (a read or a debit must never create one). */
export async function lockWallet(db: Executor, userId: string): Promise<LockedWallet | undefined> {
  const [row] = await db.select(walletColumns).from(walletAccounts).where(eq(walletAccounts.userId, userId)).for("update").limit(1);
  return row;
}

/** The user's wallet row, locked; created first when the user has none (insert-or-ignore on the unique user). */
export async function lockOrCreateWallet(db: Executor, userId: string): Promise<LockedWallet> {
  await db.insert(walletAccounts).values({ userId }).onConflictDoNothing({ target: walletAccounts.userId });
  return (await lockWallet(db, userId))!;
}

export interface NewLedgerEntry {
  walletAccountId: string;
  type: "topup_credit" | "late_topup_credit" | "order_debit" | "refund_credit" | "adjustment";
  /** Signed integer Toman; the database CHECKs keep the sign in line with the type. */
  amountToman: number;
  balanceAfterToman: number;
  idempotencyKey: string;
  orderId?: string;
  paymentIntentId?: string;
  actorUserId?: string;
  reason?: string;
}

/**
 * Writes one immutable ledger entry; null when its idempotency key (or a one-per-order/intent rule) already exists.
 * `created_at` is the insert time (`clock_timestamp()`), not the transaction start: the entry is written under
 * the wallet row lock, so history ordered by time is also the order the balances were chained in.
 */
export async function insertLedgerEntry(db: Executor, entry: NewLedgerEntry): Promise<{ id: string; createdAt: Date } | null> {
  const [row] = await db.insert(walletLedgerEntries).values({ ...entry, createdAt: sql`clock_timestamp()` }).onConflictDoNothing().returning({ id: walletLedgerEntries.id, createdAt: walletLedgerEntries.createdAt });
  return row ?? null;
}

export interface StoredEntry {
  id: string;
  walletAccountId: string;
  userId: string;
  type: NewLedgerEntry["type"];
  amountToman: number;
  balanceAfterToman: number;
  reason: string | null;
  actorUserId: string | null;
  actorGivenName: string | null;
  actorFamilyName: string | null;
  createdAt: Date;
}

/** The entry that owns an idempotency key, with its wallet's user and the acting admin's name. */
export async function findEntryByKey(db: Executor, idempotencyKey: string): Promise<StoredEntry | undefined> {
  const [row] = await db
    .select({
      id: walletLedgerEntries.id,
      walletAccountId: walletLedgerEntries.walletAccountId,
      userId: walletAccounts.userId,
      type: walletLedgerEntries.type,
      amountToman: walletLedgerEntries.amountToman,
      balanceAfterToman: walletLedgerEntries.balanceAfterToman,
      reason: walletLedgerEntries.reason,
      actorUserId: walletLedgerEntries.actorUserId,
      actorGivenName: users.givenName,
      actorFamilyName: users.familyName,
      createdAt: walletLedgerEntries.createdAt,
    })
    .from(walletLedgerEntries)
    .innerJoin(walletAccounts, eq(walletAccounts.id, walletLedgerEntries.walletAccountId))
    .leftJoin(users, eq(users.id, walletLedgerEntries.actorUserId))
    .where(eq(walletLedgerEntries.idempotencyKey, idempotencyKey))
    .limit(1);
  return row;
}

/** Moves the cached posted balance; call only while holding the wallet row lock. */
export async function setPostedBalance(db: Executor, walletAccountId: string, postedBalanceToman: number) {
  await db.update(walletAccounts).set({ postedBalanceToman }).where(eq(walletAccounts.id, walletAccountId));
}

/** Moves the cached held total; call only while holding the wallet row lock. The CHECK keeps `posted >= held >= 0`. */
export async function setHeldTotal(db: Executor, walletAccountId: string, heldTotalToman: number) {
  await db.update(walletAccounts).set({ heldTotalToman }).where(eq(walletAccounts.id, walletAccountId));
}

/** The one hold an order's wallet contribution has (unique per order); reused by every redirect. */
export async function insertHold(db: Executor, hold: { walletAccountId: string; orderId: string; amountToman: number }) {
  await db.insert(walletHolds).values(hold);
}

export interface ActiveHold {
  id: string;
  walletAccountId: string;
  amountToman: number;
}

/** The order's active hold, locked, or undefined when it has none (no wallet contribution, or already resolved). */
export async function lockActiveHold(db: Executor, orderId: string): Promise<ActiveHold | undefined> {
  const [row] = await db
    .select({ id: walletHolds.id, walletAccountId: walletHolds.walletAccountId, amountToman: walletHolds.amountToman })
    .from(walletHolds)
    .where(and(eq(walletHolds.orderId, orderId), eq(walletHolds.status, "active")))
    .for("update")
    .limit(1);
  return row;
}

/** An active hold becomes consumed (it was turned into the order's debit) exactly once. */
export async function consumeHold(db: Executor, holdId: string): Promise<boolean> {
  const rows = await db
    .update(walletHolds)
    .set({ status: "consumed", resolvedAt: sql`now()` })
    .where(and(eq(walletHolds.id, holdId), eq(walletHolds.status, "active")))
    .returning({ id: walletHolds.id });
  return rows.length > 0;
}

/** An active hold is given back (its funds are available again) exactly once. */
export async function releaseHold(db: Executor, holdId: string): Promise<boolean> {
  const rows = await db
    .update(walletHolds)
    .set({ status: "released", resolvedAt: sql`now()` })
    .where(and(eq(walletHolds.id, holdId), eq(walletHolds.status, "active")))
    .returning({ id: walletHolds.id });
  return rows.length > 0;
}
