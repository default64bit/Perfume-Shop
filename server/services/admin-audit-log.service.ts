import type { Db } from "../database/types";
import { AUDIT_PAGE_SIZE, type AdminAuditList, type AdminAuditListItem } from "../../shared/schemas/admin-audit-log";
import { changeRows } from "../../shared/utils/audit-changes";
import { listAuditEvents, type AuditListRow } from "../repositories/admin-audit.repository";

const toItem = (row: AuditListRow): AdminAuditListItem => ({
  id: row.id,
  createdAt: row.createdAt.toISOString(),
  action: row.action,
  outcome: row.outcome,
  reason: row.reason,
  actor: row.actorId && row.actorPhoneE164 ? { id: row.actorId, givenName: row.actorGivenName, familyName: row.actorFamilyName, phoneE164: row.actorPhoneE164 } : null,
  entityType: row.entityType,
  entityId: row.entityId,
  // Only the count leaves the server: the raw summary is read for these rows and not returned.
  changeCount: changeRows(row.changeSummary).length,
});

/** The newest page of audit events. Read-only: viewing the log writes no audit event (admin-audit-log spec). */
export async function listAuditLog({ db }: { db: Db }): Promise<AdminAuditList> {
  const rows = await listAuditEvents(db, AUDIT_PAGE_SIZE);
  return { items: rows.map(toItem) };
}
