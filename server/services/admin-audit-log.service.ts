import type { Db } from "../database/types";
import { auditKeysOfGroup } from "../../shared/constants/audit-actions";
import { joinInstant } from "../../shared/utils/tehran-time";
import { AUDIT_PAGE_SIZE, type AdminAuditActors, type AdminAuditListQuery, type AdminAuditEvent, type AdminAuditList, type AdminAuditListItem, type AdminAuditTargets } from "../../shared/schemas/admin-audit-log";
import { changeRows } from "../../shared/utils/audit-changes";
import { auditOpenLinkOf, type AuditLookupType } from "../../shared/utils/audit-links";
import { auditFactsOf, auditTargetOf } from "../../shared/utils/audit-sentence";
import { findAuditEvent, listAuditActors, listAuditEvents, lookupOrderNumbers, lookupPerfumeNames, lookupRoleNames, lookupUserNames, type AuditFilter, type AuditListRow } from "../repositories/admin-audit.repository";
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
  // Only allow-listed fields and a record reference leave the server for the sentence; never the raw summary.
  facts: auditFactsOf(row.action, row.changeSummary),
  target: auditTargetOf(row.action, row.entityId, row.changeSummary),
  link: null,
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAMED: readonly string[] = ["user", "role", "order", "perfume"];

/**
 * Names for the page's targets and the existence of the records Open links point to: one batched query per entity type
 * that appears (users, roles, orders, perfumes), none for a type no row or chip names. Returns the `targets` map and the
 * links whose record was found; a link whose record is gone is dropped.
 */
async function resolveTargets(db: Db, rows: readonly AuditListRow[], items: readonly AdminAuditListItem[], chip: { type: string; id: string } | null): Promise<{ targets: AdminAuditTargets; links: (AdminAuditListItem["link"])[] }> {
  const ids: Record<AuditLookupType, Set<string>> = { user: new Set(), role: new Set(), order: new Set(), perfume: new Set() };
  const wanted = rows.map((row) => auditOpenLinkOf(row.action, row.entityType, row.entityId, row.changeSummary));
  for (const item of items) if (item.target) ids[item.target.type].add(item.target.id);
  for (const link of wanted) if (link?.lookup) ids[link.lookup.type].add(link.lookup.id);
  if (chip && NAMED.includes(chip.type) && UUID.test(chip.id)) ids[chip.type as AuditLookupType].add(chip.id);
  const [user, role, order, perfume] = await Promise.all([
    ids.user.size ? lookupUserNames(db, [...ids.user]) : ({} as Record<string, string | null>),
    ids.role.size ? lookupRoleNames(db, [...ids.role]) : ({} as Record<string, string>),
    ids.order.size ? lookupOrderNumbers(db, [...ids.order]) : ({} as Record<string, number>),
    ids.perfume.size ? lookupPerfumeNames(db, [...ids.perfume]) : ({} as Record<string, { en: string | null; fa: string | null }>),
  ]);
  const exists = { user, role, order, perfume } as Record<AuditLookupType, Record<string, unknown>>;
  return {
    targets: { user: Object.fromEntries(Object.entries(user).filter((entry): entry is [string, string] => entry[1] !== null)), role, order, perfume },
    links: wanted.map((link) => (link && (!link.lookup || link.lookup.id in exists[link.lookup.type]) ? { kind: link.kind, path: link.path, permission: link.permission } : null)),
  };
}

/** A Gregorian `YYYY-MM-DD` day's start in Asia/Tehran, as an instant. */
const dayStart = (day: string) => new Date(joinInstant(day, "00:00")!);
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** From is inclusive from 00:00 and To inclusive to 24:00 of that Tehran day, so To is read as the start of the day after. */
function toFilter(query: AdminAuditListQuery): AuditFilter {
  return {
    ...(query.q ? { q: query.q } : {}),
    ...(query.group ? { actionKeys: auditKeysOfGroup(query.group) } : {}),
    ...(query.actor ? { actor: query.actor } : {}),
    ...(query.from ? { from: dayStart(query.from) } : {}),
    ...(query.to ? { until: dayStart(nextDay(query.to)) } : {}),
    // Either half of the entity chip alone is ignored.
    ...(query.entityType && query.entityId ? { entity: { type: query.entityType, id: query.entityId } } : {}),
  };
}

const keyOf = (row: AuditListRow) => ({ createdAt: row.createdAtKey, id: row.id });

/**
 * One page of audit events, newest first, 20 at a time (21 are read to know whether more exist). A cursor
 * that cannot be decoded, or that leads to an empty page, restarts at the newest events. Page position is by
 * key, so events written while browsing never repeat. Read-only: viewing the log writes no audit event.
 */
export async function listAuditLog({ db }: { db: Db }, query: AdminAuditListQuery = {}): Promise<AdminAuditList> {
  const boundary = query.cursor ? decodeAuditCursor(query.cursor) : null;
  const filter = toFilter(query);
  let rows = await listAuditEvents(db, AUDIT_PAGE_SIZE + 1, boundary, filter);
  let from = boundary;
  if (boundary && rows.length === 0) {
    from = null;
    rows = await listAuditEvents(db, AUDIT_PAGE_SIZE + 1, null, filter);
  }
  // Read newest-first from the start or after a Next boundary the extra row is the last; before a Previous boundary it is the first.
  const more = rows.length > AUDIT_PAGE_SIZE;
  const towardNewer = from?.direction === "previous";
  const page = more ? (towardNewer ? rows.slice(1) : rows.slice(0, AUDIT_PAGE_SIZE)) : rows;
  const first = page[0];
  const last = page[page.length - 1];
  const hasOlder = from?.direction === "previous" ? page.length > 0 : more;
  const hasNewer = from === null ? false : from.direction === "previous" ? more : page.length > 0;
  const base = page.map(toItem);
  const { targets, links } = await resolveTargets(db, page, base, filter.entity ?? null);
  const items = base.map((item, index) => ({ ...item, link: links[index] ?? null }));
  return {
    items,
    targets,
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

/** The Actor select's options: admins with at least one event. */
export async function listAuditActorOptions({ db }: { db: Db }): Promise<AdminAuditActors> {
  return { items: await listAuditActors(db) };
}
