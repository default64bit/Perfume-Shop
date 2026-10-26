import { and, asc, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { adminAuditEvents, orders, roles, users } from "../database/schema";

export interface NewAuditEvent {
  /** Null for the system actor (a bot-blocked unsubscribe, nobody signed in). */
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  outcome: "success" | "denied" | "failed";
  /** A safe, redacted summary of what changed (never secrets, prose bodies or personal data). */
  changeSummary?: Record<string, unknown> | null;
  reason?: string | null;
  correlationId?: string | null;
}

/** Append-only: the table rejects UPDATE and DELETE by trigger, so this is the only write there is. */
export async function insertAuditEvent(db: Executor, event: NewAuditEvent): Promise<void> {
  await db.insert(adminAuditEvents).values({
    actorUserId: event.actorUserId,
    action: event.action,
    entityType: event.entityType,
    entityId: event.entityId ?? null,
    outcome: event.outcome,
    changeSummary: event.changeSummary ?? null,
    reason: event.reason ?? null,
    correlationId: event.correlationId ?? null,
  });
}

export interface AuditListRow {
  id: string;
  createdAt: Date;
  /** The cursor key: microsecond-precise ISO text (a JavaScript date would cut it to milliseconds). */
  createdAtKey: string;
  action: string;
  outcome: "success" | "denied" | "failed";
  reason: string | null;
  entityType: string;
  entityId: string | null;
  changeSummary: unknown;
  actorId: string | null;
  actorGivenName: string | null;
  actorFamilyName: string | null;
  actorPhoneE164: string | null;
}

const timestampText = (value: unknown) => sql<string>`to_char(${value} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

const selection = {
  id: adminAuditEvents.id,
  createdAt: adminAuditEvents.createdAt,
  createdAtKey: timestampText(adminAuditEvents.createdAt),
  action: adminAuditEvents.action,
  outcome: adminAuditEvents.outcome,
  reason: adminAuditEvents.reason,
  entityType: adminAuditEvents.entityType,
  entityId: adminAuditEvents.entityId,
  changeSummary: adminAuditEvents.changeSummary,
  actorId: users.id,
  actorGivenName: users.givenName,
  actorFamilyName: users.familyName,
  actorPhoneE164: users.phoneE164,
};

/**
 * Events on `(created_at, id)`, newest first, strictly after (`next`, older) or strictly before (`previous`,
 * newer) the boundary key; with no boundary, from the newest. Returns up to `limit` rows in newest-first order
 * whichever way it was read. Read-only.
 */
export async function listAuditEvents(db: Executor, limit: number, boundary: { direction: "next" | "previous"; createdAt: string; id: string } | null): Promise<AuditListRow[]> {
  const newer = boundary?.direction === "previous";
  const key = sql`(${adminAuditEvents.createdAt}, ${adminAuditEvents.id})`;
  const rows = await db
    .select(selection)
    .from(adminAuditEvents)
    .leftJoin(users, eq(users.id, adminAuditEvents.actorUserId))
    .where(boundary ? (newer ? sql`${key} > (${boundary.createdAt}::timestamptz, ${boundary.id}::uuid)` : sql`${key} < (${boundary.createdAt}::timestamptz, ${boundary.id}::uuid)`) : undefined)
    .orderBy(...(newer ? [asc(adminAuditEvents.createdAt), asc(adminAuditEvents.id)] : [desc(adminAuditEvents.createdAt), desc(adminAuditEvents.id)]))
    .limit(limit);
  return newer ? rows.reverse() : rows;
}

/** One event with its full stored summary and request id, or null. */
export async function findAuditEvent(db: Executor, id: string): Promise<(AuditListRow & { correlationId: string | null }) | null> {
  const [row] = await db
    .select({ ...selection, correlationId: adminAuditEvents.correlationId })
    .from(adminAuditEvents)
    .leftJoin(users, eq(users.id, adminAuditEvents.actorUserId))
    .where(eq(adminAuditEvents.id, id))
    .limit(1);
  return row ?? null;
}

/**
 * Whether the actor already has a `denied`/`failed` event with this action, entity id, outcome and reason code written
 * at or after `since` (the dedupe lookup of the flood control). Uses the `(actor_user_id, created_at desc)` index.
 */
export async function hasRecentAttempt(
  db: Executor,
  key: { actorUserId: string; action: string; entityId: string | null; outcome: "denied" | "failed"; reasonCode: string },
  since: Date,
): Promise<boolean> {
  const [row] = await db
    .select({ id: adminAuditEvents.id })
    .from(adminAuditEvents)
    .where(
      and(
        eq(adminAuditEvents.actorUserId, key.actorUserId),
        eq(adminAuditEvents.action, key.action),
        key.entityId === null ? isNull(adminAuditEvents.entityId) : eq(adminAuditEvents.entityId, key.entityId),
        eq(adminAuditEvents.outcome, key.outcome),
        sql`${adminAuditEvents.changeSummary} ->> 'reasonCode' = ${key.reasonCode}`,
        gte(adminAuditEvents.createdAt, since),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/** Given and family names of the users, one query. A user with no name is simply absent: a target is never shown by phone. */
export async function lookupUserNames(db: Executor, ids: readonly string[]): Promise<Record<string, string>> {
  const rows = await db.select({ id: users.id, givenName: users.givenName, familyName: users.familyName }).from(users).where(inArray(users.id, [...ids]));
  const names: Record<string, string> = {};
  for (const row of rows) {
    const name = `${row.givenName ?? ""} ${row.familyName ?? ""}`.trim();
    if (name) names[row.id] = name;
  }
  return names;
}

/** Role names, one query. */
export async function lookupRoleNames(db: Executor, ids: readonly string[]): Promise<Record<string, string>> {
  const rows = await db.select({ id: roles.id, name: roles.name }).from(roles).where(inArray(roles.id, [...ids]));
  return Object.fromEntries(rows.map((row) => [row.id, row.name]));
}

/** Order numbers by order id, one query. */
export async function lookupOrderNumbers(db: Executor, ids: readonly string[]): Promise<Record<string, number>> {
  const rows = await db.select({ id: orders.id, orderNumber: orders.orderNumber }).from(orders).where(inArray(orders.id, [...ids]));
  return Object.fromEntries(rows.map((row) => [row.id, Number(row.orderNumber)]));
}
