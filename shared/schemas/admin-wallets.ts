import { z } from "zod";
import { adminListQuerySchema } from "./admin-list";

// Shared by the admin wallets API (Zod at the boundary) and the Wallets pages (admin-wallets spec).

export const WALLET_LIST_FILTERS = ["balance", "held", "pending"] as const;
export type WalletListFilter = (typeof WALLET_LIST_FILTERS)[number];

/**
 * `GET /api/v1/admin/wallets`: the search box `q` (an exact phone, or part of a wallet owner's name),
 * the optional Show filter and the page.
 */
export const adminWalletListQuerySchema = adminListQuerySchema.extend({
  filter: z.enum(WALLET_LIST_FILTERS).optional(),
});
export type AdminWalletListQuery = z.output<typeof adminWalletListQuerySchema>;

export interface AdminWalletRow {
  userId: string;
  givenName: string | null;
  familyName: string | null;
  phoneE164: string;
  disabled: boolean;
  postedBalanceToman: number;
  heldToman: number;
  /** Posted balance minus held funds: what the user may spend. */
  availableToman: number;
  /** Open top-ups still inside their deadline, plus open reconciliation cases on the user's payment intents. */
  pendingCount: number;
  /** `wallet_accounts.updated_at`; null for a user with no wallet row. */
  lastActivityAt: string | null;
}

export interface AdminWalletList {
  items: AdminWalletRow[];
  total: number;
  page: number;
  pageSize: number;
  /** Shop-wide sums over every wallet, whatever the search or filter. */
  totals: { postedToman: number; heldToman: number };
}

// ---------------------------------------------------------------------------------------------
// The wallet detail reads and the adjustment (admin-wallets spec "API contract").
// ---------------------------------------------------------------------------------------------

export const WALLET_ENTRY_TYPES = ["topup_credit", "late_topup_credit", "order_debit", "refund_credit", "adjustment"] as const;
export type WalletEntryType = (typeof WALLET_ENTRY_TYPES)[number];

export interface AdminWalletUser {
  id: string;
  givenName: string | null;
  familyName: string | null;
  phoneE164: string;
  disabled: boolean;
}

export interface AdminWalletHold {
  orderId: string;
  orderNumber: number;
  amountToman: number;
  createdAt: string;
}

export interface AdminWalletPendingTopup {
  intentId: string;
  amountToman: number;
  deadlineAt: string;
  redirectCount: number;
}

export interface AdminWalletOpenCase {
  id: string;
  intentKind: "order" | "wallet_topup";
  reason: string;
  expectedAmountToman: number;
  openedAt: string;
  orderNumber: number | null;
}

export interface AdminWalletBalances {
  postedBalanceToman: number;
  heldToman: number;
  availableToman: number;
}

/** One wallet's header, active holds and pending payments. Every open reconciliation case is listed, whatever its reason. */
export interface AdminWalletDetail extends AdminWalletBalances {
  user: AdminWalletUser;
  /** True when the requesting admin is this user, so the client offers no adjustment (the server answers `403 own_wallet`). */
  ownWallet: boolean;
  holds: AdminWalletHold[];
  pendingTopups: AdminWalletPendingTopup[];
  openCases: AdminWalletOpenCase[];
}

/** A posted ledger entry as an admin sees it: with the adjusting admin, which the shopper never sees. */
export interface AdminWalletTransaction {
  id: string;
  type: WalletEntryType;
  /** Signed integer Toman. */
  amountToman: number;
  balanceAfterToman: number;
  createdAt: string;
  orderNumber: number | null;
  paymentIntentId: string | null;
  reason: string | null;
  actor: { id: string; name: string | null } | null;
}

export interface AdminWalletTransactionList {
  items: AdminWalletTransaction[];
  total: number;
  page: number;
  pageSize: number;
}

/** `GET .../transactions?page=`. */
export const adminWalletTransactionsQuerySchema = adminListQuerySchema.pick({ page: true });
export type AdminWalletTransactionsQuery = z.output<typeof adminWalletTransactionsQuerySchema>;

export const ADJUSTMENT_MIN_TOMAN = 1;
export const ADJUSTMENT_MAX_TOMAN = 100_000_000;
export const ADJUSTMENT_REASON_MIN = 5;
export const ADJUSTMENT_REASON_MAX = 200;

/** `POST .../adjustments`: one direction, a whole positive amount, the customer-facing reason and the dialog's request id. */
export const walletAdjustmentBodySchema = z.object({
  direction: z.enum(["credit", "debit"], { errorMap: () => ({ message: "invalid" }) }),
  amountToman: z
    .number({ required_error: "required", invalid_type_error: "invalid" })
    .int("invalid")
    .min(ADJUSTMENT_MIN_TOMAN, "out_of_range")
    .max(ADJUSTMENT_MAX_TOMAN, "out_of_range"),
  reason: z
    .string({ required_error: "required", invalid_type_error: "invalid" })
    .trim()
    .min(ADJUSTMENT_REASON_MIN, "too_short")
    .max(ADJUSTMENT_REASON_MAX, "too_long"),
  requestId: z.string({ required_error: "required", invalid_type_error: "invalid" }).uuid("invalid"),
});
export type WalletAdjustmentBody = z.output<typeof walletAdjustmentBodySchema>;

export interface WalletAdjustmentResult {
  entry: AdminWalletTransaction;
  balances: AdminWalletBalances;
}
