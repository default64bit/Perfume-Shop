import { z } from "zod";

export type WalletLedgerType = "topup_credit" | "late_topup_credit" | "order_debit" | "refund_credit" | "adjustment";
export type PendingTopupState = "waiting" | "under_review";

/** One top-up that is still open or under review (wallet spec "Pending payments are shown prominently"). */
export interface PendingTopup {
  id: string;
  amountToman: number;
  state: PendingTopupState;
  deadlineAt: string;
  /** Continue payment is allowed: waiting, fewer than three redirects used, no unresolved payment in flight. */
  canContinue: boolean;
}

/** `GET /api/v1/me/wallet`: integer Toman; available-to-spend is the posted balance minus active holds. */
export interface WalletResponse {
  postedBalanceToman: number;
  heldToman: number;
  availableToman: number;
  pendingTopups: PendingTopup[];
  topupLimits: { minToman: number; maxToman: number };
}

/**
 * One posted ledger entry. The amount is signed (debits are negative). `orderId` and `orderNumber` are set for order
 * payments and refunds, `reason` only for an adjustment; the admin's identity is never included.
 */
export interface WalletTransaction {
  id: string;
  type: WalletLedgerType;
  amountToman: number;
  createdAt: string;
  /** The order an order payment or refund belongs to (the row links to its dialog), or null. */
  orderId: string | null;
  orderNumber: number | null;
  reason: string | null;
}

export interface WalletTransactionsResponse {
  items: WalletTransaction[];
  nextCursor: string | null;
}

/** `GET /api/v1/me/wallet/transactions?cursor=`: the only input; the user is always the session's own. */
export const walletTransactionsQuerySchema = z.object({
  cursor: z
    .string()
    .max(1024)
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
});
