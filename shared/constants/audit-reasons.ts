// The closed set of reasons a refused or failed admin attempt is recorded under (audit-log spec "Failed attempts are
// recorded safely"), and which API answers map to one. Anything not listed here is not an audit event: validation (400),
// not found (404), state conflicts (409, 422), throttling (429) and unexpected server errors (5xx) are not recorded.
export const AUDIT_REASON_CODES = [
  "missing_permission",
  "forbidden_section",
  "own_order",
  "own_review",
  "own_wallet",
  "own_account",
  "own_case",
  "super_required",
  "default_admin_protected",
  "unreadable",
] as const;
export type AuditReasonCode = (typeof AUDIT_REASON_CODES)[number];

export interface AuditReason {
  reasonCode: AuditReasonCode;
  outcome: "denied" | "failed";
}

/** The `data.code` of each recordable answer, by status. A `403 forbidden` is the permission guard's own answer. */
const DENIED: Record<number, Record<string, AuditReasonCode>> = {
  403: {
    forbidden: "missing_permission",
    forbidden_section: "forbidden_section",
    own_order: "own_order",
    own_review: "own_review",
    own_wallet: "own_wallet",
    own_account: "own_account",
    own_case: "own_case",
    super_required: "super_required",
  },
  409: { default_admin_protected: "default_admin_protected" },
};

/**
 * What to record for an API answer, or null when it is not an audit event. A refusal is `denied`; the one `failed`
 * event is an authorized reveal of a refund destination that cannot be read (`500 refund_destination_unreadable`).
 */
export function auditReasonOf(statusCode: number, code: string | undefined): AuditReason | null {
  if (!code) return null;
  const denied = DENIED[statusCode]?.[code];
  if (denied) return { reasonCode: denied, outcome: "denied" };
  if (statusCode === 500 && code === "refund_destination_unreadable") return { reasonCode: "unreadable", outcome: "failed" };
  return null;
}
