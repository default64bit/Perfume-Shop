import { describe, expect, it } from "vitest";
import { bulkNoFundsBodySchema, isLowRisk, isNeedsReview, reconciliationListQuerySchema, resolveBodySchema } from "../../../shared/schemas/admin-reconciliation";
import { RECONCILIATION_REASONS } from "../../../shared/constants/database-enums";
import { buildReconciliationListUrlQuery, parseReconciliationListUrl, reconciliationListApiQuery } from "../../../shared/utils/reconciliation-list-url";

// The Payment reconciliation contract (admin-payment-reconciliation spec): which cases need review, the form
// rules of each resolution, the bulk limit and the page's URL state.
const base = { evidenceReference: "ZP-123456", reason: "Portal shows the payment" };

describe("case types", () => {
  it("splits every reason into needs review or likely returned automatically, never both", () => {
    for (const reason of RECONCILIATION_REASONS) expect(isNeedsReview(reason) !== isLowRisk(reason), reason).toBe(true);
    expect(["unknown", "late_success", "amount_mismatch", "duplicate_success"].every((r) => isNeedsReview(r as never))).toBe(true);
    expect(["no_callback", "superseded_success"].every((r) => isLowRisk(r as never))).toBe(true);
  });

  it("excludes uncertain Zibal cases (including no_callback and superseded_success) from low-risk bulk dismissal", () => {
    for (const reason of RECONCILIATION_REASONS) {
      expect(isLowRisk(reason, "zibal"), reason).toBe(false);
      expect(isNeedsReview(reason, "zibal"), reason).toBe(true);
    }
    expect(isLowRisk("no_callback", "zarinpal")).toBe(true);
    expect(isLowRisk("superseded_success", "zarinpal")).toBe(true);
  });
});

describe("list query", () => {
  it("defaults to the Open tab, all subjects and page 1", () => {
    expect(reconciliationListQuerySchema.parse({})).toEqual({ tab: "open", subject: "all", page: 1 });
  });
  it("refuses an unknown tab, type or subject", () => {
    expect(reconciliationListQuerySchema.safeParse({ tab: "all" }).success).toBe(false);
    expect(reconciliationListQuerySchema.safeParse({ type: "lost" }).success).toBe(false);
    expect(reconciliationListQuerySchema.safeParse({ subject: "wallet" }).success).toBe(false);
  });
});

describe("resolve body", () => {
  it("accepts no money received with only the common fields, and trims them", () => {
    const body = resolveBodySchema.parse({ resolution: "no_funds_received", evidenceReference: "  ZP   1  ", reason: "  nothing in the portal " });
    expect(body).toEqual({ resolution: "no_funds_received", evidenceReference: "ZP 1", reason: "nothing in the portal" });
  });
  it("needs the evidence reference (1 to 200) and the reason (5 to 500)", () => {
    const issues = (input: Record<string, unknown>) => {
      const parsed = resolveBodySchema.safeParse({ resolution: "no_funds_received", ...base, ...input });
      return parsed.success ? [] : parsed.error.issues.map((issue) => `${issue.path.join(".")}:${issue.message}`);
    };
    expect(issues({ evidenceReference: "   " })).toEqual(["evidenceReference:required"]);
    expect(issues({ evidenceReference: "x".repeat(201) })).toEqual(["evidenceReference:too_long"]);
    expect(issues({ evidenceReference: "x".repeat(200) })).toEqual([]);
    expect(issues({ reason: "no" })).toEqual(["reason:too_short"]);
    expect(issues({ reason: "x".repeat(501) })).toEqual(["reason:too_long"]);
  });
  it("needs an explicit confirmed amount for a credit, 1 to 100,000,000 integer Toman", () => {
    const credit = { resolution: "wallet_credit", ...base };
    expect(resolveBodySchema.safeParse(credit).success).toBe(false);
    expect(resolveBodySchema.parse({ ...credit, confirmedAmountToman: 480_000 }).confirmedAmountToman).toBe(480_000);
    for (const confirmedAmountToman of [0, -1, 1.5, 100_000_001, "480000"]) expect(resolveBodySchema.safeParse({ ...credit, confirmedAmountToman }).success, String(confirmedAmountToman)).toBe(false);
    expect(resolveBodySchema.safeParse({ ...credit, confirmedAmountToman: 100_000_000 }).success).toBe(true);
  });
  it("needs the transfer reference and date for a return, and refuses them elsewhere", () => {
    const ret = { resolution: "manual_return", ...base, confirmedAmountToman: 500_000 };
    expect(resolveBodySchema.safeParse(ret).success).toBe(false);
    expect(resolveBodySchema.safeParse({ ...ret, externalReference: "BANK-1" }).success).toBe(false);
    expect(resolveBodySchema.parse({ ...ret, externalReference: " BANK-1 ", transferredOn: "2026-10-20" })).toMatchObject({ externalReference: "BANK-1", transferredOn: "2026-10-20" });
    expect(resolveBodySchema.safeParse({ ...ret, externalReference: "BANK-1", transferredOn: "2026-02-30" }).success).toBe(false);
    expect(resolveBodySchema.safeParse({ ...ret, externalReference: "x".repeat(101), transferredOn: "2026-10-20" }).success).toBe(false);
    expect(resolveBodySchema.safeParse({ resolution: "wallet_credit", ...base, confirmedAmountToman: 5, externalReference: "BANK-1" }).success).toBe(false);
    expect(resolveBodySchema.safeParse({ resolution: "no_funds_received", ...base, confirmedAmountToman: 5 }).success).toBe(false);
  });
  it("refuses an unknown resolution and any key the contract does not name", () => {
    expect(resolveBodySchema.safeParse({ resolution: "refund", ...base }).success).toBe(false);
    expect(resolveBodySchema.safeParse({ resolution: "no_funds_received", ...base, destination: "IR062960000000100324200001" }).success).toBe(false);
  });
});

describe("bulk body", () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
  it("takes 1 to 20 distinct case ids with one evidence note and one reason", () => {
    expect(bulkNoFundsBodySchema.safeParse({ caseIds: ids(20), ...base }).success).toBe(true);
    expect(bulkNoFundsBodySchema.safeParse({ caseIds: ids(21), ...base }).success).toBe(false);
    expect(bulkNoFundsBodySchema.safeParse({ caseIds: [], ...base }).success).toBe(false);
    expect(bulkNoFundsBodySchema.safeParse({ caseIds: [ids(1)[0], ids(1)[0]], ...base }).success).toBe(false);
    expect(bulkNoFundsBodySchema.safeParse({ caseIds: ["nope"], ...base }).success).toBe(false);
    expect(bulkNoFundsBodySchema.safeParse({ caseIds: ids(2), evidenceReference: "", reason: "fine reason" }).success).toBe(false);
  });
});

describe("URL state", () => {
  it("writes only what differs from the defaults, and reads it back", () => {
    expect(buildReconciliationListUrlQuery({ tab: "open", subject: "all", page: 1 })).toEqual({});
    const state = { tab: "resolved", type: "late_success", subject: "topup", q: "09121234567", page: 3, case: "abc" } as const;
    const query = buildReconciliationListUrlQuery(state);
    expect(query).toEqual({ tab: "resolved", type: "late_success", subject: "topup", q: "09121234567", page: "3", case: "abc" });
    expect(parseReconciliationListUrl(query)).toEqual(state);
  });
  it("drops invalid values", () => {
    expect(parseReconciliationListUrl({ tab: "all", type: "lost", subject: "x", page: "0", q: "   " })).toEqual({ tab: "open", subject: "all", page: 1 });
    expect(parseReconciliationListUrl({ page: "2.5" }).page).toBe(1);
  });
  it("sends the API the tab always and never the open case", () => {
    expect(reconciliationListApiQuery({ tab: "open", subject: "all", page: 1, case: "abc" })).toEqual({ tab: "open" });
    expect(reconciliationListApiQuery({ tab: "resolved", subject: "order", page: 2 })).toEqual({ tab: "resolved", subject: "order", page: "2" });
  });
});
