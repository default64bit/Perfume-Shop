import type { Db } from "../database/types";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import type { AdminContactMessageItem, AdminContactMessageList, AdminContactMessageListQuery } from "../../shared/schemas/admin-contact-messages";
import { normalizeIranianTelephone } from "../../shared/utils/phone";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import * as repository from "../repositories/contact-messages.repository";
import { containsPattern } from "../repositories/search.repository";

// The admin Messages list (admin-shop-content spec "Messages tab", "Messages API"). Listing is not audited and no
// personal field is logged; the caller has already been checked for the content permission.

export interface AdminContactMessageDeps {
  db: Db;
}

const fullName = (givenName: string | null, familyName: string | null) => [givenName, familyName].map((part) => part?.trim()).filter(Boolean).join(" ") || null;

function toItem(row: repository.MessageListRow): AdminContactMessageItem {
  return {
    id: row.id,
    status: row.status,
    givenName: row.givenName,
    familyName: row.familyName,
    phoneE164: row.phoneE164,
    signedIn: row.signedIn,
    excerpt: row.excerpt,
    locale: row.locale,
    createdAt: row.createdAt.toISOString(),
    handledAt: row.handledAt?.toISOString() ?? null,
    handler: row.handlerId ? { id: row.handlerId, name: fullName(row.handlerGivenName, row.handlerFamilyName) } : null,
    personalPurgedAt: row.personalPurgedAt?.toISOString() ?? null,
  };
}

/**
 * The search box is one field with two meanings: text that normalizes as an Iranian mobile or landline is an exact
 * phone match; anything else is an escaped, normalized contains-match on the given name, the family name and the text.
 */
export function classifyMessageSearch(q: string | undefined): { phoneE164?: string; pattern?: string } {
  if (!q) return {};
  const phoneE164 = normalizeIranianTelephone(q);
  if (phoneE164) return { phoneE164 };
  const normalized = normalizeSearchText(q);
  return normalized ? { pattern: containsPattern(normalized) } : {};
}

/** One page of a status tab, 20 per page. A page past the end answers with the last page. */
export async function listAdminContactMessages({ db }: AdminContactMessageDeps, query: AdminContactMessageListQuery): Promise<AdminContactMessageList> {
  const filters: repository.MessageListFilters = { status: query.status, ...classifyMessageSearch(query.q) };
  const [total, counts] = await Promise.all([repository.countFiltered(db, filters), repository.countByStatus(db)]);
  const lastPage = Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE));
  const page = Math.min(query.page, lastPage);
  const rows = total === 0 ? [] : await repository.listMessages(db, filters, { offset: pageOffset(page), limit: ADMIN_PAGE_SIZE });
  return { items: rows.map(toItem), page, pageSize: ADMIN_PAGE_SIZE, hasNext: page < lastPage, counts };
}
