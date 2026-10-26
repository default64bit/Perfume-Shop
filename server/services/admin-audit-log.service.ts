import type { Db } from "../database/types";
import { AUDIT_PAGE_SIZE, type AdminAuditEvent, type AdminAuditList, type AdminAuditListItem } from "../../shared/schemas/admin-audit-log";
import { changeRows } from "../../shared/utils/audit-changes";
import { findAuditEvent, listAuditEvents, type AuditListRow } from "../repositories/admin-audit.repository";
import { decodeAuditCursor, encodeAuditCursor } from "../utils/audit-cursor";
import { DomainError } from "../utils/domain-errors";

const toActor = (row: AuditListRow): AdminAuditListItem["actor"] =>
  row.actorId && row.actorPhoneE164 ? { id: row.actorId, givenName: row.actorGivenName, familyName: row.actorFamilyName, phoneE164: row.actorPhoneE164 } : null;

const toItem = (row: AuditListRow): AdminAuditListItem => ({
  id: row.id,
  createdAt: row.createdAt.toISOString(),
  action: row.action,
  outcome: row.outcome,
  reason: row.reason,
  actor: toActor(row),
  entityType: row.entityType,
  entityId: row.entityId,
  // Only the count leaves the server in the list: the raw summary is read for these rows and not returned.
  changeCount: changeRows(row.changeSummary).length,
});

const keyOf = (row: AuditListRow) => ({ createdAt: row.createdAtKey, id: row.id });

/**
 * One page of audit events, newest first, 20 at a time (21 are read to know whether more exist). A cursor
 * that cannot be decoded, or that leads to an empty page, restarts at the newest events. Page position is by
 * key, so events written while browsing never repeat. Read-only: viewing the log writes no audit event.
 */
export async function listAuditLog({ db }: { db: Db }, cursor?: string): Promise<AdminAuditList> {
  const boundary = cursor ? decodeAuditCursor(cursor) : null;
  let rows = await listAuditEvents(db, AUDIT_PAGE_SIZE + 1, boundary);
  let from = boundary;
  if (boundary && rows.length === 0) {
    from = null;
    rows = await listAuditEvents(db, AUDIT_PAGE_SIZE + 1, null);
  }
  // Read newest-first from the start or after a Next boundary the extra row is the last; before a Previous boundary it is the first.
  const more = rows.length > AUDIT_PAGE_SIZE;
  const towardNewer = from?.direction === "previous";
  const page = more ? (towardNewer ? rows.slice(1) : rows.slice(0, AUDIT_PAGE_SIZE)) : rows;
  const first = page[0];
  const last = page[page.length - 1];
  const hasOlder = from?.direction === "previous" ? page.length > 0 : more;
  const hasNewer = from === null ? false : from.direction === "previous" ? more : page.length > 0;
  return {
    items: page.map(toItem),
    nextCursor: hasOlder && last ? encodeAuditCursor("next", keyOf(last)) : null,
    previousCursor: hasNewer && first ? encodeAuditCursor("previous", keyOf(first)) : null,
  };
}

/** One event in full. A well-formed id that names no event is a 404. */
export async function getAuditEvent({ db }: { db: Db }, id: string): Promise<AdminAuditEvent> {
  const row = await findAuditEvent(db, id);
  if (!row) throw new DomainError(404, "Not Found", "not_found");
  return { id: row.id, createdAt: row.createdAt.toISOString(), action: row.action, outcome: row.outcome, reason: row.reason, actor: toActor(row), entityType: row.entityType, entityId: row.entityId, correlationId: row.correlationId, summary: row.changeSummary };
}
