import type { Db } from "../database/types";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import type { AdminWalletList, AdminWalletListQuery, AdminWalletRow } from "../../shared/schemas/admin-wallets";
import { normalizeIranianMobile } from "../../shared/utils/phone";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import * as repository from "../repositories/admin-wallets.repository";
import { containsPattern } from "../repositories/search.repository";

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
