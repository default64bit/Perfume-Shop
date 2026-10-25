import type { Db, Tx } from "../database/types";
import { insertAuditEvent } from "../repositories/admin-audit.repository";

export interface AuditEntry {
  /** Stable action key, e.g. `brand.create`, `product.publish`. */
  action: string;
  entityType: string;
  entityId?: string | null;
  changeSummary?: Record<string, unknown>;
  reason?: string;
}

export interface AuditContext {
  actorUserId: string;
  /** The request id, so an audit event can be matched to the structured logs. */
  correlationId?: string;
}

/**
 * Runs a mutation and its audit event in one database transaction (audit-log spec): if either
 * fails, neither is committed, so there is never an unaudited admin mutation. `work` returns the
 * mutation's result together with the audit entry describing it (it knows the new entity id).
 * Services use this for every admin write; handlers never touch the audit table.
 */
export async function auditedTransaction<T>(
  db: Db,
  context: AuditContext,
  work: (tx: Tx) => Promise<{ result: T; audit: AuditEntry | AuditEntry[] | null }>,
): Promise<T> {
  return db.transaction(async (tx) => {
    const { result, audit } = await work(tx);
    // A mutation that turned out to change nothing has nothing to audit; a batch audits each of its records.
    for (const entry of audit === null ? [] : Array.isArray(audit) ? audit : [audit]) {
      await insertAuditEvent(tx, {
        actorUserId: context.actorUserId,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        outcome: "success",
        changeSummary: entry.changeSummary ?? null,
        reason: entry.reason ?? null,
        correlationId: context.correlationId ?? null,
      });
    }
    return result;
  });
}
