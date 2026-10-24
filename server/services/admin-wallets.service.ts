import type { Db } from "../database/types";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import type {
  AdminWalletDetail,
  AdminWalletList,
  AdminWalletListQuery,
  AdminWalletRow,
  AdminWalletTransaction,
  AdminWalletTransactionList,
  AdminWalletTransactionsQuery,
  WalletAdjustmentBody,
  WalletAdjustmentResult,
} from "../../shared/schemas/admin-wallets";
import { normalizeIranianMobile } from "../../shared/utils/phone";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import * as repository from "../repositories/admin-wallets.repository";
import { containsPattern } from "../repositories/search.repository";
import * as ledger from "../repositories/wallet-ledger.repository";
import { findCounters } from "../repositories/wallet.repository";
import { DomainError, idempotencyConflict, insufficientFunds, ownWallet } from "../utils/domain-errors";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";
import type { AdminActor } from "./authorization";

export interface AdminWalletDeps {
  db: Db;
  now?: () => Date;
}

/**
 * The search box is one field with two meanings (admin-wallets spec): an Iranian mobile number is an
 * exact phone match across all users; anything else is a normalized contains-match on the given and
 * family names of wallet owners.
 */
export function classifyWalletSearch(q: string | undefined): { phoneE164?: string; namePattern?: string } {
  if (!q) return {};
  const phoneE164 = normalizeIranianMobile(q);
  if (phoneE164) return { phoneE164 };
  const normalized = normalizeSearchText(q);
  return normalized ? { namePattern: containsPattern(normalized) } : {};
}

/** The admin Wallets list, newest activity first, 20 per page, with the shop-wide totals. A read: it writes nothing. */
export async function listAdminWallets({ db, now = () => new Date() }: AdminWalletDeps, query: AdminWalletListQuery): Promise<AdminWalletList> {
  const [{ rows, total }, totals] = await Promise.all([
    repository.listWallets(db, { ...classifyWalletSearch(query.q), filter: query.filter }, { offset: pageOffset(query.page), limit: ADMIN_PAGE_SIZE }, now()),
    repository.walletTotals(db),
  ]);
  const items: AdminWalletRow[] = rows.map((row) => ({
    userId: row.userId,
    givenName: row.givenName,
    familyName: row.familyName,
    phoneE164: row.phoneE164,
    disabled: row.disabled,
    postedBalanceToman: row.postedBalanceToman,
    heldToman: row.heldToman,
    availableToman: row.postedBalanceToman - row.heldToman,
    pendingCount: row.pendingCount,
    lastActivityAt: row.lastActivityAt?.toISOString() ?? null,
  }));
  return { items, total, page: query.page, pageSize: ADMIN_PAGE_SIZE, totals };
}

const notFound = () => new DomainError(404, "Not Found", "not_found");
const fullName = (givenName: string | null, familyName: string | null) => [givenName, familyName].map((part) => part?.trim()).filter(Boolean).join(" ") || null;

/**
 * One wallet's header, holds and pending payments, keyed by user id so it works for a user with no
 * wallet row (zeros). A read: no wallet row is created and no intent is expired; an open top-up past
 * its deadline is not listed as waiting. An unknown user is a 404.
 */
export async function getAdminWallet({ db, now = () => new Date() }: AdminWalletDeps, actorId: string, userId: string): Promise<AdminWalletDetail> {
  const user = await repository.findUser(db, userId);
  if (!user) throw notFound();
  const [counters, holds, topups, cases] = await Promise.all([
    findCounters(db, userId),
    repository.activeHolds(db, userId),
    repository.waitingTopups(db, userId, now()),
    repository.openCasesOf(db, userId),
  ]);
  const postedBalanceToman = counters?.postedBalanceToman ?? 0;
  const heldToman = counters?.heldTotalToman ?? 0;
  return {
    user,
    ownWallet: user.id === actorId,
    postedBalanceToman,
    heldToman,
    availableToman: postedBalanceToman - heldToman,
    holds: holds.map((hold) => ({ ...hold, createdAt: hold.createdAt.toISOString() })),
    pendingTopups: topups.map((topup) => ({ ...topup, deadlineAt: topup.deadlineAt.toISOString() })),
    openCases: cases.map((row) => ({ ...row, openedAt: row.openedAt.toISOString() })),
  };
}

export const toTransaction = (row: repository.TransactionRecord): AdminWalletTransaction => ({
  id: row.id,
  type: row.type,
  amountToman: row.amountToman,
  balanceAfterToman: row.balanceAfterToman,
  createdAt: row.createdAt.toISOString(),
  orderNumber: row.orderNumber,
  paymentIntentId: row.paymentIntentId,
  reason: row.reason,
  actor: row.actorId ? { id: row.actorId, name: fullName(row.actorGivenName, row.actorFamilyName) } : null,
});

/** One page of a user's posted ledger entries, newest first, with the adjusting admin's name. An unknown user is a 404. */
export async function listAdminWalletTransactions({ db }: AdminWalletDeps, userId: string, query: AdminWalletTransactionsQuery): Promise<AdminWalletTransactionList> {
  if (!(await repository.findUser(db, userId))) throw notFound();
  const { rows, total } = await repository.transactionsPage(db, userId, { offset: pageOffset(query.page), limit: ADMIN_PAGE_SIZE });
  return { items: rows.map(toTransaction), total, page: query.page, pageSize: ADMIN_PAGE_SIZE };
}

const balancesOf = (postedBalanceToman: number, heldToman: number) => ({ postedBalanceToman, heldToman, availableToman: postedBalanceToman - heldToman });

const entryOf = (entry: ledger.StoredEntry): AdminWalletTransaction => ({
  id: entry.id,
  type: entry.type,
  amountToman: entry.amountToman,
  balanceAfterToman: entry.balanceAfterToman,
  createdAt: entry.createdAt.toISOString(),
  orderNumber: null,
  paymentIntentId: null,
  reason: entry.reason,
  actor: entry.actorUserId ? { id: entry.actorUserId, name: fullName(entry.actorGivenName, entry.actorFamilyName) } : null,
});

/**
 * Posts one wallet adjustment (admin-wallets spec "Wallet adjustment") and reports whether it was a replay.
 * One transaction: the wallet row lock (created only for a credit) serialises it with top-up
 * settlement and holds; a replay of the same `requestId` and values returns the original entry
 * without posting; a deduction above Spendable (posted minus active holds) is refused; the ledger
 * entry, the posted balance and the `wallet.adjust` audit event commit together or not at all.
 */
export async function adjustWallet(
  { db }: AdminWalletDeps,
  actor: AdminActor,
  context: AuditContext,
  userId: string,
  body: WalletAdjustmentBody,
): Promise<{ result: WalletAdjustmentResult; replayed: boolean }> {
  if (userId === actor.userId) throw ownWallet();
  const signed = body.direction === "credit" ? body.amountToman : -body.amountToman;
  const key = `adjustment:${body.requestId}`;
  let replayed = false;

  const result = await auditedTransaction(db, context, async (tx) => {
    if (!(await repository.findUser(tx, userId))) throw notFound();
    const wallet = body.direction === "credit" ? await ledger.lockOrCreateWallet(tx, userId) : await ledger.lockWallet(tx, userId);

    // The same request id again: the same user, amount and reason is a replay, anything else a conflict.
    const existing = await ledger.findEntryByKey(tx, key);
    if (existing) {
      if (existing.userId !== userId || existing.type !== "adjustment" || existing.amountToman !== signed || existing.reason !== body.reason) throw idempotencyConflict();
      replayed = true;
      const current = await findCounters(tx, userId);
      return { result: { entry: entryOf(existing), balances: balancesOf(current?.postedBalanceToman ?? 0, current?.heldTotalToman ?? 0) }, audit: null };
    }

    const posted = wallet?.postedBalanceToman ?? 0;
    const held = wallet?.heldTotalToman ?? 0;
    // A deduction never touches held funds; with no wallet row there is nothing to deduct and no row is created.
    if (body.direction === "debit" && (!wallet || body.amountToman > posted - held)) throw insufficientFunds(posted - held);

    const balanceAfter = posted + signed;
    const written = await ledger.insertLedgerEntry(tx, {
      walletAccountId: wallet!.id,
      type: "adjustment",
      amountToman: signed,
      balanceAfterToman: balanceAfter,
      actorUserId: actor.userId,
      reason: body.reason,
      idempotencyKey: key,
    });
    // The key was taken by a concurrent request on another wallet between the lookup and the insert.
    if (!written) throw idempotencyConflict();
    await ledger.setPostedBalance(tx, wallet!.id, balanceAfter);
    const stored = (await ledger.findEntryByKey(tx, key))!;
    return {
      result: { entry: entryOf(stored), balances: balancesOf(balanceAfter, held) },
      audit: {
        action: "wallet.adjust",
        entityType: "wallet",
        entityId: wallet!.id,
        reason: body.reason,
        changeSummary: { userId, amountToman: signed, balanceBeforeToman: posted, balanceAfterToman: balanceAfter, ledgerEntryId: stored.id },
      },
    };
  });
  return { result, replayed };
}
