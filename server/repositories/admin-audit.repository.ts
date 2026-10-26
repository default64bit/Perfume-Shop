import type { Executor } from "../database/types";
import { adminAuditEvents } from "../database/schema";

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
