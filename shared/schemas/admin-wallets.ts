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
