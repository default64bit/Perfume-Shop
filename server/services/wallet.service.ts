import { PAYMENT_MAX_REDIRECTS } from "../../shared/constants/payments";
import { expireDueIntents } from "./payment-expiry.service";
import type { PendingTopup, WalletResponse, WalletTransaction, WalletTransactionsResponse } from "../../shared/schemas/wallet";
import type { Db } from "../database/types";
import * as repository from "../repositories/wallet.repository";
import { validationFailed } from "../utils/domain-errors";
import { decodeWalletCursor, encodeWalletCursor } from "../utils/wallet-cursor";

/** History rows per batch (wallet spec: 20 with a "Show more" button). */
export const WALLET_PAGE_SIZE = 20;

interface Base {
  db: Db;
  userId: string;
}

/**
 * The user's wallet (wallet spec): posted balance, held funds, available-to-spend (posted minus
 * active holds, from the account's two counters) and the top-ups still open or under review. A user
 * with no wallet row reads as zeros, and a read never creates the row.
 */
export async function getWallet({
  db,
  userId,
  now,
  topupLimits,
  maxRedirects = () => PAYMENT_MAX_REDIRECTS,
}: Base & { now: () => Date; topupLimits: { minToman: number; maxToman: number }; maxRedirects?: (provider: string | null) => number }): Promise<WalletResponse> {
  // Lazily: a top-up past its deadline is expired (and its case opened) before it is shown as pending.
  await expireDueIntents({ db, now }, { userId });
  const [counters, pending] = await Promise.all([repository.findCounters(db, userId), repository.pendingTopups(db, userId, now())]);
  const posted = counters?.postedBalanceToman ?? 0;
  const held = counters?.heldTotalToman ?? 0;
  return {
    postedBalanceToman: posted,
    heldToman: held,
    availableToman: posted - held,
    pendingTopups: pending.map(
      (row): PendingTopup => ({
        id: row.id,
        amountToman: row.amountToman,
        state: row.underReview ? "under_review" : "waiting",
        deadlineAt: row.deadlineAt.toISOString(),
        // The same rule the continue endpoint enforces: a redirect is left for this provider, and no unresolved payment is in flight.
        canContinue: !row.underReview && row.redirectCount < maxRedirects(row.provider) && !row.verifying,
      }),
    ),
    topupLimits: { minToman: topupLimits.minToman, maxToman: topupLimits.maxToman },
  };
}

/**
 * One batch of the user's posted ledger entries, newest first, with an opaque keyset cursor on
 * `(created_at, id)`. Holds are not ledger entries and never appear. A cursor that does not decode is
 * a `400 validation_failed` naming the cursor.
 */
export async function listWalletTransactions({ db, userId, cursor }: Base & { cursor?: string }): Promise<WalletTransactionsResponse> {
  let after = null;
  if (cursor !== undefined) {
    after = decodeWalletCursor(cursor);
    if (!after) throw validationFailed({ cursor: ["invalid"] });
  }
  // One extra row says whether another batch exists.
  const rows = await repository.ledgerPage(db, userId, after, WALLET_PAGE_SIZE + 1);
  const page = rows.slice(0, WALLET_PAGE_SIZE);
  const last = page.at(-1);
  return {
    items: page.map(
      (row): WalletTransaction => ({
        id: row.id,
        type: row.type,
        amountToman: row.amountToman,
        createdAt: row.createdAt.toISOString(),
        orderId: row.orderId,
        orderNumber: row.orderNumber,
        reason: row.reason,
      }),
    ),
    nextCursor: rows.length > WALLET_PAGE_SIZE && last ? encodeWalletCursor({ createdAt: last.createdAtKey, id: last.id }) : null,
  };
}

