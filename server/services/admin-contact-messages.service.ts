import type { Db } from "../database/types";
import { attentionDedupeKey } from "../../shared/constants/notification-catalog";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import type { AdminContactMessageDetail, AdminContactMessageItem, AdminContactMessageList, AdminContactMessageListQuery } from "../../shared/schemas/admin-contact-messages";
import { normalizeIranianTelephone } from "../../shared/utils/phone";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import * as repository from "../repositories/contact-messages.repository";
import { containsPattern } from "../repositories/search.repository";
import { DomainError } from "../utils/domain-errors";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";
import { resolveAttention } from "./notification-events.service";
import type { AdminActor } from "./authorization";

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

function toDetail(row: repository.MessageDetailRow): AdminContactMessageDetail {
  return {
    id: row.id,
    status: row.status,
    givenName: row.givenName,
    familyName: row.familyName,
    phoneE164: row.phoneE164,
    signedIn: row.userId !== null,
    userId: row.userId,
    body: row.body,
    locale: row.locale,
    createdAt: row.createdAt.toISOString(),
    handledAt: row.handledAt?.toISOString() ?? null,
    handler: row.handlerId ? { id: row.handlerId, name: fullName(row.handlerGivenName, row.handlerFamilyName) } : null,
    personalPurgedAt: row.personalPurgedAt?.toISOString() ?? null,
  };
}

/** One message in full; an unknown id is a 404. Opening a message is not audited and changes no inbox read state. */
export async function getAdminContactMessage({ db }: AdminContactMessageDeps, id: string): Promise<AdminContactMessageDetail> {
  const row = await repository.findMessage(db, id);
  if (!row) throw new DomainError(404, "Not Found", "not_found");
  return toDetail(row);
}

/**
 * Marks a message handled (`new` to `handled`, no way back). In one transaction: lock the row, set the handler and
 * time, audit `contact_message.mark_handled` (status change only, never a personal field) and resolve the inbox item
 * for every admin. Repeating it returns the current state and writes nothing, so no second audit event.
 */
export async function handleAdminContactMessage({ db }: AdminContactMessageDeps, actor: AdminActor, context: AuditContext, id: string): Promise<AdminContactMessageDetail> {
  return auditedTransaction(db, context, async (tx) => {
    const locked = await repository.lockMessage(tx, id);
    if (!locked) throw new DomainError(404, "Not Found", "not_found");
    if (locked.status === "handled") return { result: toDetail((await repository.findMessage(tx, id))!), audit: null };
    await repository.applyHandled(tx, id, { handledBy: actor.userId, at: new Date() });
    await resolveAttention(tx, attentionDedupeKey("contact.message_waiting", { messageId: id }));
    return {
      result: toDetail((await repository.findMessage(tx, id))!),
      audit: { action: "contact_message.mark_handled", entityType: "contact_message", entityId: id, changeSummary: { from: "new", to: "handled" } },
    };
  });
}
