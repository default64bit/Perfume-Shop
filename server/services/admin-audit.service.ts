import type { Db, Tx } from "../database/types";
import type { AuditReasonCode } from "../../shared/constants/audit-reasons";
import { countRecentAttempts, hasAttemptMarker, hasRecentAttempt, insertAuditEvent } from "../repositories/admin-audit.repository";
import { writeLog } from "../utils/logger";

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
  /** Facts merged into every event's change summary (the catalog import marks its events `import: true`). */
  summaryExtra?: Record<string, unknown>;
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
  return db.transaction((tx) => auditedIn(tx, context, work));
}

/**
 * The same mutation-plus-audit step inside a transaction the caller already owns (the catalog import runs a
 * perfume's create, publish and the brand created on the way in one). It writes the audit events in `tx` and does
 * not commit: a later failure in the caller's transaction rolls the events back with the mutation.
 */
export async function auditedIn<T>(
  tx: Tx,
  context: AuditContext,
  work: (tx: Tx) => Promise<{ result: T; audit: AuditEntry | AuditEntry[] | null }>,
): Promise<T> {
  const { result, audit } = await work(tx);
  // A mutation that turned out to change nothing has nothing to audit; a batch audits each of its records.
  for (const entry of audit === null ? [] : Array.isArray(audit) ? audit : [audit]) {
    await insertAuditEvent(tx, {
      actorUserId: context.actorUserId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      outcome: "success",
      changeSummary: context.summaryExtra ? { ...entry.changeSummary, ...context.summaryExtra } : (entry.changeSummary ?? null),
      reason: entry.reason ?? null,
      correlationId: context.correlationId ?? null,
    });
  }
  return result;
}

/** The same refusal by the same admin is written once per window; the log shows the first attempt of a burst. */
export const ATTEMPT_DEDUPE_MS = 15 * 60 * 1000;
/** At most this many `denied`/`failed` events are recorded per admin in any rolling window; then one marker, then nothing. */
export const ATTEMPT_CAP = 20;
export const ATTEMPT_CAP_WINDOW_HOURS = 24;
export const ATTEMPT_CAP_WINDOW_MS = ATTEMPT_CAP_WINDOW_HOURS * 60 * 60 * 1000;
/** The single event that says further refusals in the window are not being written. */
export const ATTEMPT_MARKER_ACTION = "audit.attempts_suppressed";

/** The recording runs after the answer is decided and must never hold it up for long. */
export const ATTEMPT_WRITE_TIMEOUT_MS = 2000;

/** A refused attempt, as the error handler knows it: only closed values, never a body, query, header or the permissions held. */
export interface AdminAttempt {
  actorUserId: string;
  action: string;
  entityType: string;
  entityId: string | null;
  outcome: "denied" | "failed";
  reasonCode: AuditReasonCode;
  /** For `forbidden_section`: the form sections refused (a closed list from the service). */
  sections?: readonly string[];
  /** The permission keys the endpoint requires. */
  permissions: readonly string[];
  method: string;
  /** The registry pattern, not the concrete URL. */
  route: string;
  correlationId?: string;
}

export interface AttemptDeps {
  db: Db;
  now?: () => Date;
  timeoutMs?: number;
  log?: (level: "warn" | "error", message: string, fields: Record<string, unknown>) => void;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The route's `:id` exactly as sent, but only if it is a well-formed uuid: never looked up, never a free string. */
export const entityIdFromRoute = (raw: string | undefined): string | null => (raw !== undefined && UUID.test(raw) ? raw : null);

type Written = "written" | "deduplicated" | "suppressed";

async function writeAttempt(db: Db, attempt: AdminAttempt, since: Date, windowStart: Date): Promise<Written> {
  return db.transaction(async (tx): Promise<Written> => {
    const duplicate = await hasRecentAttempt(tx, { actorUserId: attempt.actorUserId, action: attempt.action, entityId: attempt.entityId, outcome: attempt.outcome, reasonCode: attempt.reasonCode }, since);
    if (duplicate) return "deduplicated";
    // Per-actor cap: past it, one marker per window and then nothing. Nothing is ever updated or counted up.
    if ((await countRecentAttempts(tx, attempt.actorUserId, windowStart, ATTEMPT_MARKER_ACTION)) >= ATTEMPT_CAP) {
      if (!(await hasAttemptMarker(tx, attempt.actorUserId, windowStart, ATTEMPT_MARKER_ACTION))) {
        await insertAuditEvent(tx, {
          actorUserId: attempt.actorUserId,
          action: ATTEMPT_MARKER_ACTION,
          entityType: "audit_log",
          entityId: null,
          outcome: "denied",
          changeSummary: { windowHours: ATTEMPT_CAP_WINDOW_HOURS, cap: ATTEMPT_CAP },
          correlationId: attempt.correlationId ?? null,
        });
      }
      return "suppressed";
    }
    await insertAuditEvent(tx, {
      actorUserId: attempt.actorUserId,
      action: attempt.action,
      entityType: attempt.entityType,
      entityId: attempt.entityId,
      outcome: attempt.outcome,
      changeSummary: { reasonCode: attempt.reasonCode, permissions: [...attempt.permissions], method: attempt.method, route: attempt.route, ...(attempt.sections ? { sections: [...attempt.sections] } : {}) },
      correlationId: attempt.correlationId ?? null,
    });
    return "written";
  });
}

/**
 * Best-effort record of a refused admin attempt (audit-log spec "Failed attempts are recorded safely"). It runs after the
 * refusal was decided, on its own short transaction bounded by a timeout, and never throws: a write that errors or times
 * out leaves one `audit_write_failed` line and the response unchanged; a deduplicated attempt leaves
 * `admin_attempt_not_recorded`. Nothing is retried or queued.
 */
export async function recordAdminAttempt(deps: AttemptDeps, attempt: AdminAttempt): Promise<Written | "failed"> {
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? ((level, message, fields) => writeLog(level, message, fields, attempt.correlationId));
  const fields = { outcome: attempt.outcome, action: attempt.action, reasonCode: attempt.reasonCode, actorId: attempt.actorUserId };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error("audit write timed out"), { name: "AuditWriteTimeout" })), deps.timeoutMs ?? ATTEMPT_WRITE_TIMEOUT_MS);
    });
    const result = await Promise.race([writeAttempt(deps.db, attempt, new Date(now().getTime() - ATTEMPT_DEDUPE_MS), new Date(now().getTime() - ATTEMPT_CAP_WINDOW_MS)), timeout]);
    // A skipped write is never silent: the first attempt of a burst is in the log, and so is every one skipped after it.
    if (result === "deduplicated" || result === "suppressed") log("warn", "admin_attempt_not_recorded", { ...fields, requestId: attempt.correlationId, skipped: result === "deduplicated" ? "duplicate" : "cap" });
    return result;
  } catch (error) {
    log("error", "audit_write_failed", { ...fields, requestId: attempt.correlationId, errorClass: error instanceof Error ? error.name : "unknown" });
    return "failed";
  } finally {
    clearTimeout(timer);
  }
}
