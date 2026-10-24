import { and, desc, eq, gt, isNotNull, like, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Executor } from "../database/types";
import { orders, paymentIntents, paymentReconciliationCases, users, walletAccounts, walletHolds, walletLedgerEntries } from "../database/schema";
import type { WalletListFilter } from "../../shared/schemas/admin-wallets";

export interface AdminWalletFilters {
  /** An exact phone (`+989...`): matches any user, with or without a wallet row. */
  phoneE164?: string;
  /** `%text%` with LIKE metacharacters escaped, matched against the normalized given and family names of wallet owners. */
  namePattern?: string;
  filter?: WalletListFilter;
}

export interface AdminWalletRecord {
  userId: string;
  givenName: string | null;
  familyName: string | null;
  phoneE164: string;
  disabled: boolean;
  postedBalanceToman: number;
  heldToman: number;
  pendingCount: number;
  lastActivityAt: Date | null;
}

// The persisted names are raw text, so the stored side is normalized in SQL the way
// `normalizeSearchText` normalizes the query: Arabic Yeh/Alef Maksura/Yeh with hamza and Kaf become
// the Persian letters, Persian and Arabic-Indic digits become ASCII, and the zero-width non-joiner,
// tatweel and harakat are dropped (the characters past the replacement string are deleted).
// Latin diacritics are not folded on the stored side.
const FROM_CHARS = "يىئك٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹‌ـًٌٍَُِّْٰٟ";
const TO_CHARS = "ییی" + "ک" + "0123456789" + "0123456789";

/** The searchable full name of a wallet owner. */
const normalizedName = sql`lower(translate(btrim(coalesce(${users.givenName}, '') || ' ' || coalesce(${users.familyName}, '')), ${FROM_CHARS}, ${TO_CHARS}))`;

/**
 * Open reconciliation cases on any of the user's payment intents, plus the user's open top-ups still
 * inside their deadline. `now` is a parameter: the read never runs the expiry, so an open intent past
 * its deadline is simply not counted.
 */
const pendingCountOf = (now: Date): SQL<number> => sql<number>`(
  (SELECT count(*) FROM payment_intents pi
     WHERE pi.user_id = ${users.id} AND pi.kind = 'wallet_topup' AND pi.status = 'open' AND pi.deadline_at > ${now.toISOString()}::timestamptz)
  + (SELECT count(*) FROM payment_reconciliation_cases c
       JOIN payment_intents pi ON pi.id = c.payment_intent_id
       WHERE pi.user_id = ${users.id} AND c.status = 'open')
)::int`;

function where(f: AdminWalletFilters, now: Date): SQL {
  const conditions: (SQL | undefined)[] = [
    // A phone search reaches every user; any other search is among wallet owners only.
    f.phoneE164 ? eq(users.phoneE164, f.phoneE164) : isNotNull(walletAccounts.id),
    !f.phoneE164 && f.namePattern ? like(normalizedName, f.namePattern) : undefined,
    f.filter === "balance" ? gt(walletAccounts.postedBalanceToman, 0) : undefined,
    f.filter === "held" ? gt(walletAccounts.heldTotalToman, 0) : undefined,
    f.filter === "pending" ? sql`${pendingCountOf(now)} > 0` : undefined,
  ];
  return and(...conditions.filter((c): c is SQL => c !== undefined))!;
}

/** Newest wallet activity first, then wallet id; a user with no wallet row (phone search only) has no activity. */
export async function listWallets(db: Executor, filters: AdminWalletFilters, page: { offset: number; limit: number }, now: Date) {
  const condition = where(filters, now);
  const [rows, [count]] = await Promise.all([
    db
      .select({
        userId: users.id,
        givenName: users.givenName,
        familyName: users.familyName,
        phoneE164: users.phoneE164,
        disabled: sql<boolean>`${users.status} = 'disabled'`,
        postedBalanceToman: sql`coalesce(${walletAccounts.postedBalanceToman}, 0)`.mapWith(Number),
        heldToman: sql`coalesce(${walletAccounts.heldTotalToman}, 0)`.mapWith(Number),
        pendingCount: pendingCountOf(now),
        lastActivityAt: walletAccounts.updatedAt,
      })
      .from(users)
      .leftJoin(walletAccounts, eq(walletAccounts.userId, users.id))
      .where(condition)
      .orderBy(sql`${walletAccounts.updatedAt} DESC NULLS LAST`, sql`${walletAccounts.id} DESC NULLS LAST`)
      .limit(page.limit)
      .offset(page.offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(users)
      .leftJoin(walletAccounts, eq(walletAccounts.userId, users.id))
      .where(condition),
  ]);
  return { rows: rows as AdminWalletRecord[], total: count?.total ?? 0 };
}

/** Sums over every wallet row: not narrowed by the search or filter. */
export async function walletTotals(db: Executor): Promise<{ postedToman: number; heldToman: number }> {
  const [row] = await db
    .select({
      postedToman: sql<number>`coalesce(sum(${walletAccounts.postedBalanceToman}), 0)::float8`,
      heldToman: sql<number>`coalesce(sum(${walletAccounts.heldTotalToman}), 0)::float8`,
    })
    .from(walletAccounts);
  return { postedToman: Number(row?.postedToman ?? 0), heldToman: Number(row?.heldToman ?? 0) };
}

// ---------------------------------------------------------------------------------------------
// One wallet's detail reads. All are reads: nothing here creates a wallet row or runs the expiry.
// ---------------------------------------------------------------------------------------------

export interface WalletUserRecord {
  id: string;
  givenName: string | null;
  familyName: string | null;
  phoneE164: string;
  disabled: boolean;
}

export async function findUser(db: Executor, userId: string): Promise<WalletUserRecord | undefined> {
  const [row] = await db
    .select({ id: users.id, givenName: users.givenName, familyName: users.familyName, phoneE164: users.phoneE164, disabled: sql<boolean>`${users.status} = 'disabled'` })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row;
}

/** Active holds, newest first, with the order's number. */
export async function activeHolds(db: Executor, userId: string) {
  const rows = await db
    .select({ orderId: walletHolds.orderId, orderNumber: orders.orderNumber, amountToman: walletHolds.amountToman, createdAt: walletHolds.createdAt })
    .from(walletHolds)
    .innerJoin(walletAccounts, eq(walletAccounts.id, walletHolds.walletAccountId))
    .innerJoin(orders, eq(orders.id, walletHolds.orderId))
    .where(and(eq(walletAccounts.userId, userId), eq(walletHolds.status, "active")))
    .orderBy(desc(walletHolds.createdAt), desc(walletHolds.id));
  return rows.map((row) => ({ ...row, orderNumber: Number(row.orderNumber) }));
}

/** Top-ups still open with a deadline in the future (`now` is a parameter: a past-deadline intent is simply not waiting). */
export async function waitingTopups(db: Executor, userId: string, now: Date) {
  return db
    .select({ intentId: paymentIntents.id, amountToman: paymentIntents.amountToman, deadlineAt: paymentIntents.deadlineAt, redirectCount: paymentIntents.redirectCount })
    .from(paymentIntents)
    .where(and(eq(paymentIntents.userId, userId), eq(paymentIntents.kind, "wallet_topup"), eq(paymentIntents.status, "open"), gt(paymentIntents.deadlineAt, now)))
    .orderBy(desc(paymentIntents.createdAt), desc(paymentIntents.id));
}

/** Every open reconciliation case on the user's payment intents (top-up or order), whatever its reason. */
export async function openCasesOf(db: Executor, userId: string) {
  const rows = await db
    .select({
      id: paymentReconciliationCases.id,
      intentKind: paymentReconciliationCases.intentKind,
      reason: paymentReconciliationCases.reason,
      expectedAmountToman: paymentReconciliationCases.expectedAmountToman,
      openedAt: paymentReconciliationCases.openedAt,
      orderNumber: orders.orderNumber,
    })
    .from(paymentReconciliationCases)
    .innerJoin(paymentIntents, eq(paymentIntents.id, paymentReconciliationCases.paymentIntentId))
    .leftJoin(orders, eq(orders.id, paymentIntents.orderId))
    .where(and(eq(paymentIntents.userId, userId), eq(paymentReconciliationCases.status, "open")))
    .orderBy(desc(paymentReconciliationCases.openedAt), desc(paymentReconciliationCases.id));
  return rows.map((row) => ({ ...row, orderNumber: row.orderNumber === null ? null : Number(row.orderNumber) }));
}

export interface TransactionRecord {
  id: string;
  type: "topup_credit" | "late_topup_credit" | "order_debit" | "refund_credit" | "adjustment";
  amountToman: number;
  balanceAfterToman: number;
  createdAt: Date;
  orderNumber: number | null;
  paymentIntentId: string | null;
  reason: string | null;
  actorId: string | null;
  actorGivenName: string | null;
  actorFamilyName: string | null;
}

const actors = alias(users, "ledger_actors");

/** One page of posted ledger entries, newest first (`created_at` then `id` descending), with the adjusting admin. */
export async function transactionsPage(db: Executor, userId: string, page: { offset: number; limit: number }) {
  const where = eq(walletAccounts.userId, userId);
  const [rows, [count]] = await Promise.all([
    db
      .select({
        id: walletLedgerEntries.id,
        type: walletLedgerEntries.type,
        amountToman: walletLedgerEntries.amountToman,
        balanceAfterToman: walletLedgerEntries.balanceAfterToman,
        createdAt: walletLedgerEntries.createdAt,
        orderNumber: orders.orderNumber,
        paymentIntentId: walletLedgerEntries.paymentIntentId,
        reason: walletLedgerEntries.reason,
        actorId: actors.id,
        actorGivenName: actors.givenName,
        actorFamilyName: actors.familyName,
      })
      .from(walletLedgerEntries)
      .innerJoin(walletAccounts, eq(walletAccounts.id, walletLedgerEntries.walletAccountId))
      .leftJoin(orders, eq(orders.id, walletLedgerEntries.orderId))
      .leftJoin(actors, eq(actors.id, walletLedgerEntries.actorUserId))
      .where(where)
      .orderBy(desc(walletLedgerEntries.createdAt), desc(walletLedgerEntries.id))
      .limit(page.limit)
      .offset(page.offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(walletLedgerEntries)
      .innerJoin(walletAccounts, eq(walletAccounts.id, walletLedgerEntries.walletAccountId))
      .where(where),
  ]);
  return {
    rows: rows.map((row) => ({ ...row, orderNumber: row.orderNumber === null ? null : Number(row.orderNumber) })) as TransactionRecord[],
    total: count?.total ?? 0,
  };
}
