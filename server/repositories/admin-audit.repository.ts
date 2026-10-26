import { desc, eq } from "drizzle-orm";
import type { Executor } from "../database/types";
import { adminAuditEvents, users } from "../database/schema";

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

/** The newest events first, ties broken by id so the order is stable. Read-only. */
export async function listAuditEvents(db: Executor, limit: number): Promise<AuditListRow[]> {
  return db
    .select({
      id: adminAuditEvents.id,
      createdAt: adminAuditEvents.createdAt,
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
    })
    .from(adminAuditEvents)
    .leftJoin(users, eq(users.id, adminAuditEvents.actorUserId))
    .orderBy(desc(adminAuditEvents.createdAt), desc(adminAuditEvents.id))
    .limit(limit);
}
