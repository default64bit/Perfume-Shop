// The closed set of reasons a refused admin attempt is recorded under (audit-log spec "Failed attempts are recorded
// safely"), and which API answers map to one. Anything not listed here is not an audit event.
export const AUDIT_REASON_CODES = ["missing_permission"] as const;
export type AuditReasonCode = (typeof AUDIT_REASON_CODES)[number];

/** The reason of a recordable refusal, or null: only a `403 forbidden` is recorded so far. */
export function auditReasonOf(statusCode: number, code: string | undefined): AuditReasonCode | null {
  if (statusCode === 403 && code === "forbidden") return "missing_permission";
  return null;
}
