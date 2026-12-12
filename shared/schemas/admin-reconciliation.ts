import { z } from "zod";
import { requiredOrInvalid } from "./issue-messages";
import { RECONCILIATION_REASONS, type RECONCILIATION_RESOLUTIONS } from "../constants/database-enums";
import { adminListQuerySchema } from "./admin-list";
import { cleanMultiline } from "./cancellation-requests";

// The Payment reconciliation page and its API (admin-payment-reconciliation spec): the queue, the case Sheet
// and the resolutions. Which cases open and why is owned by the payments spec.

export type ReconciliationReason = (typeof RECONCILIATION_REASONS)[number];
export type ReconciliationResolution = (typeof RECONCILIATION_RESOLUTIONS)[number];

/** Money may have been kept: a person must look. */
export const NEEDS_REVIEW_REASONS = ["unknown", "late_success", "amount_mismatch", "duplicate_success"] as const satisfies readonly ReconciliationReason[];
/** Zarinpal returns an unverified payment by itself, so these may be closed in bulk as "no money received". */
export const LOW_RISK_REASONS = ["no_callback", "superseded_success"] as const satisfies readonly ReconciliationReason[];
/** Providers whose unverified payments are confirmed to return automatically; standard Zibal IPG is excluded and requires individual review. */
export const BULK_DISMISSIBLE_PROVIDERS = ["zarinpal", "mock"] as const;

export const isBulkDismissibleProvider = (provider: string | null | undefined): boolean =>
  provider === undefined || provider === null || (BULK_DISMISSIBLE_PROVIDERS as readonly string[]).includes(provider);

export const isLowRisk = (reason: ReconciliationReason, provider?: string | null): boolean =>
  (LOW_RISK_REASONS as readonly string[]).includes(reason) && isBulkDismissibleProvider(provider);

export const isNeedsReview = (reason: ReconciliationReason, provider?: string | null): boolean => !isLowRisk(reason, provider);

export const RECONCILIATION_TABS = ["open", "resolved"] as const;
export type ReconciliationTab = (typeof RECONCILIATION_TABS)[number];
export const RECONCILIATION_SUBJECTS = ["all", "order", "topup"] as const;
export type ReconciliationSubjectFilter = (typeof RECONCILIATION_SUBJECTS)[number];

export const CONFIRMED_AMOUNT_MIN = 1;
export const CONFIRMED_AMOUNT_MAX = 100_000_000;
export const EVIDENCE_MAX = 200;
export const RESOLUTION_REASON_MIN = 5;
export const RESOLUTION_REASON_MAX = 500;
export const TRANSFER_REFERENCE_MAX = 100;
export const BULK_CASE_LIMIT = 20;

/** `GET /api/v1/admin/reconciliation-cases?tab=&type=&subject=&q=&page=`. */
export const reconciliationListQuerySchema = adminListQuerySchema.extend({
  tab: z.enum(RECONCILIATION_TABS).default("open"),
  type: z.enum(RECONCILIATION_REASONS).optional(),
  subject: z.enum(RECONCILIATION_SUBJECTS).default("all"),
});
export type ReconciliationListQuery = z.output<typeof reconciliationListQuerySchema>;

export type ReconciliationSubject =
  | { kind: "order"; orderId: string; orderNumber: number }
  | { kind: "topup" };

export interface ReconciliationListItem {
  id: string;
  openedAt: string;
  reason: ReconciliationReason;
  subject: ReconciliationSubject;
  /** The shopper who paid: their account's name (may be empty) and phone. */
  customer: { userId: string; name: string; phone: string };
  expectedAmountToman: number;
  authority: string | null;
  /** The payment gateway for the attempt (e.g. `zarinpal`, `zibal`, `mock`). */
  provider?: string;
  /** The order's state, or the top-up's status. */
  subjectState: string;
  /** The subject is still live, so the case cannot be resolved yet. */
  live: boolean;
  resolution: ReconciliationResolution | null;
  confirmedAmountToman: number | null;
  resolvedByName: string | null;
  resolvedAt: string | null;
}

export interface ReconciliationList {
  items: ReconciliationListItem[];
  total: number;
  page: number;
  pageSize: number;
  /** Open needs-review cases, whatever the tab or filters: the tab label and the nav badge. */
  needsReviewCount: number;
  /** Open low-risk cases, whatever the filters. */
  lowRiskCount: number;
}

export interface ReconciliationAttempt {
  providerReference: string | null;
  redirectedAt: string | null;
  callbackReceivedAt: string | null;
  verificationStartedAt: string | null;
  verifiedAt: string | null;
  /** The attempt's recorded outcome (`redirected`, `failed`, `unknown`, `succeeded`, `superseded`...) and the safe response code. */
  status: string;
  safeResponseCode: string | null;
}

export interface ReconciliationCaseDetail {
  id: string;
  reason: ReconciliationReason;
  status: "open" | "resolved";
  openedAt: string;
  expectedAmountToman: number;
  authority: string | null;
  attempt: ReconciliationAttempt;
  customer: { userId: string; name: string; phone: string };
  subject:
    | { kind: "order"; orderId: string; orderNumber: number; state: string; payableTotalToman: number; live: boolean; deadlineAt: string | null }
    | { kind: "topup"; state: string; amountToman: number; live: boolean; deadlineAt: string | null };
  /** The other cases on the same payment intent. */
  otherCases: { id: string; reason: ReconciliationReason; status: "open" | "resolved" }[];
  resolution: {
    resolution: ReconciliationResolution;
    resolvedByName: string | null;
    resolvedAt: string;
    evidenceReference: string;
    reason: string;
    confirmedAmountToman: number | null;
    amountMismatchReason: string | null;
    externalReference: string | null;
    transferredOn: string | null;
  } | null;
  /** An order case where the shop asked the shopper for their details, and what they supplied (kind and date, never the value). */
  returnDetails: { requestedAt: string; destination: { kind: "card" | "iban"; addedAt: string } | null } | null;
  /** The viewer holds `resolve-payment-reconciliation`. */
  canResolve: boolean;
  /** The case is about the viewer's own payment, so another admin must resolve it. */
  ownCase: boolean;
  /** The viewer holds `view-refund-destinations` and the shopper has supplied details. */
  canReveal: boolean;
}

const evidence = z
  .string(requiredOrInvalid)
  .transform((value) => value.replace(/\s+/g, " ").trim())
  .pipe(z.string().min(1, "required").max(EVIDENCE_MAX, "too_long"));

const longText = (min: number, max: number) =>
  z
    .string(requiredOrInvalid)
    .transform((value) => cleanMultiline(value))
    .pipe(z.string().min(min, "too_short").max(max, "too_long"));

const isoDay = z
  .string(requiredOrInvalid)
  .regex(/^\d{4}-\d{2}-\d{2}$/, "invalid")
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value), "invalid");

const transferReference = z
  .string(requiredOrInvalid)
  .transform((value) => value.replace(/\s+/g, " ").trim())
  .pipe(z.string().min(1, "required").max(TRANSFER_REFERENCE_MAX, "too_long"));

const amount = z
  .number(requiredOrInvalid)
  .int("invalid")
  .min(CONFIRMED_AMOUNT_MIN, "too_small")
  .max(CONFIRMED_AMOUNT_MAX, "too_large");

/**
 * `POST .../resolve`. Every resolution needs the evidence reference and the internal reason. A credit or a
 * return also names the confirmed amount (never assumed by the server); a return adds the bank transfer
 * reference and date. A "no money received" carries none of those. Which resolutions a subject allows, and
 * whether a different amount has its mismatch reason, are checked against the case by the service.
 */
export const resolveBodySchema = z
  .object({
    resolution: z.enum(["wallet_credit", "manual_return", "no_funds_received"], requiredOrInvalid),
    evidenceReference: evidence,
    reason: longText(RESOLUTION_REASON_MIN, RESOLUTION_REASON_MAX),
    confirmedAmountToman: amount.optional(),
    amountMismatchReason: longText(RESOLUTION_REASON_MIN, RESOLUTION_REASON_MAX).optional(),
    externalReference: transferReference.optional(),
    transferredOn: isoDay.optional(),
  })
  .strict()
  .superRefine((body, ctx) => {
    const need = (field: keyof typeof body) => {
      if (body[field] === undefined) ctx.addIssue({ code: "custom", path: [field], message: "required" });
    };
    const refuse = (field: keyof typeof body) => {
      if (body[field] !== undefined) ctx.addIssue({ code: "custom", path: [field], message: "not_allowed" });
    };
    if (body.resolution === "no_funds_received") {
      for (const field of ["confirmedAmountToman", "amountMismatchReason", "externalReference", "transferredOn"] as const) refuse(field);
      return;
    }
    need("confirmedAmountToman");
    if (body.resolution === "wallet_credit") {
      refuse("externalReference");
      refuse("transferredOn");
    } else {
      need("externalReference");
      need("transferredOn");
    }
  });
export type ResolveBody = z.output<typeof resolveBodySchema>;

/** `POST .../bulk-no-funds`: up to 20 low-risk cases, one evidence note and one reason applied to each. */
export const bulkNoFundsBodySchema = z
  .object({
    caseIds: z.array(z.string().uuid("invalid"), requiredOrInvalid).min(1, "required").max(BULK_CASE_LIMIT, "too_many"),
    evidenceReference: evidence,
    reason: longText(RESOLUTION_REASON_MIN, RESOLUTION_REASON_MAX),
  })
  .strict()
  .refine((body) => new Set(body.caseIds).size === body.caseIds.length, { path: ["caseIds"], message: "duplicate" });
export type BulkNoFundsBody = z.output<typeof bulkNoFundsBodySchema>;

export interface ResolveResult {
  id: string;
  status: "resolved";
  resolution: ReconciliationResolution;
  confirmedAmountToman: number | null;
}

export interface BulkResult {
  resolved: string[];
}

export interface RequestDetailsResult {
  id: string;
  requestedAt: string;
}
