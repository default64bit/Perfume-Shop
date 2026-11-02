// @vitest-environment node
import { describe, expect, it } from "vitest";
import { brands } from "../../server/database/schema";
import { ATTEMPT_CAP, ATTEMPT_CAP_WINDOW_MS, ATTEMPT_MARKER_ACTION, auditedTransaction, recordAdminAttempt, type AdminAttempt } from "../../server/services/admin-audit.service";
import { attemptFromRefusal } from "../../server/utils/admin-attempts";
import { toApiErrorBody } from "../../server/utils/api-error";
import { DomainError, forbiddenSection, ownAccount, ownCase, ownOrder, ownReview, ownWallet, superRequired } from "../../server/utils/domain-errors";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The refusals thrown inside a transaction by business rules are recorded as `denied` from the error handler (the rolled-back
// transaction cannot hold the event), and the per-actor flood cap (audit-log spec "Failed attempts are recorded safely").
dbSuite("recording rule-guard refusals and the flood cap", () => {
  const fx = useCatalogFixtures();
  const ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
  const logs: { message: string; fields: Record<string, unknown> }[] = [];
  const log = (_level: string, message: string, fields: Record<string, unknown>) => void logs.push({ message, fields });
  const rows = () => fx.q("SELECT action, outcome, entity_id, change_summary, correlation_id FROM admin_audit_events ORDER BY created_at, id");
  const brandCount = async () => Number((await fx.q("SELECT count(*)::int AS n FROM brands"))[0]!.n);

  /** What a refusal inside a mutation does: write, then throw, rolling the write back; the error handler then records it. */
  async function refuse(actorUserId: string, error: DomainError, request: { method: string; path: string }) {
    const caught = await auditedTransaction(fx.db, { actorUserId }, async (tx) => {
      await tx.insert(brands).values({ nameEn: `Rolled back ${Math.random()}` });
      throw error;
    }).catch((e: unknown) => e);
    const attempt = attemptFromRefusal({ ...request, admin: { userId: actorUserId, permissions: ["manage-x"] }, requestId: "req-3" }, toApiErrorBody(caught));
    return attempt ? recordAdminAttempt({ db: fx.db, log }, attempt) : null;
  }

  const CASES: [string, DomainError, { method: string; path: string }, string, string][] = [
    ["own_order", ownOrder(), { method: "POST", path: `/api/v1/admin/orders/${ID}/refund` }, "refund.choose", ID],
    ["own_order", ownOrder(), { method: "POST", path: `/api/v1/admin/cancellation-requests/${ID}/approve` }, "cancellation_request.approve", ID],
    ["own_review", ownReview(), { method: "POST", path: `/api/v1/admin/reviews/${ID}/verify` }, "review.verify", ID],
    ["own_wallet", ownWallet(), { method: "POST", path: `/api/v1/admin/wallets/${ID}/adjustments` }, "wallet.adjust", ID],
    ["own_account", ownAccount(), { method: "POST", path: `/api/v1/admin/users/${ID}/disable` }, "user.disable", ID],
    ["own_case", ownCase(), { method: "POST", path: `/api/v1/admin/reconciliation-cases/${ID}/resolve` }, "reconciliation.resolve", ID],
    ["super_required", superRequired(), { method: "PUT", path: `/api/v1/admin/users/${ID}/roles` }, "user.roles", ID],
    ["default_admin_protected", new DomainError(409, "Conflict", "default_admin_protected"), { method: "POST", path: `/api/v1/admin/users/${ID}/demote` }, "user.demote", ID],
    ["forbidden_section", forbiddenSection(["prices", "images"]), { method: "PUT", path: `/api/v1/admin/products/${ID}` }, "product.update", ID],
  ];

  for (const [reason, error, request, action, entityId] of CASES) {
    it(`${reason} on ${action}: the mutation is rolled back, no success event exists and one denied event records the reason`, async () => {
      const actor = await fx.user();
      expect(await refuse(actor, error, request)).toBe("written");
      expect(await brandCount()).toBe(0);
      const found = await rows();
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ action, outcome: "denied", entity_id: entityId, correlation_id: "req-3" });
      expect(found[0]!.change_summary).toMatchObject({ reasonCode: reason, method: request.method });
      if (reason === "forbidden_section") expect(found[0]!.change_summary.sections).toEqual(["prices", "images"]);
      else expect(Object.keys(found[0]!.change_summary).sort()).toEqual(["method", "permissions", "reasonCode", "route"]);
    });
  }

  it("records nothing for validation, not found, state conflicts, throttling, server errors, or a request without a stash", async () => {
    const actor = await fx.user();
    const path = `/api/v1/admin/brands/${ID}`;
    for (const error of [new DomainError(400, "Bad Request", "validation_failed"), new DomainError(404, "Not Found", "not_found"), new DomainError(409, "Conflict", "stale_version"), new DomainError(422, "Unprocessable", "x"), new DomainError(429, "Too Many", "rate_limited"), new DomainError(500, "Internal", "internal-error")]) {
      expect(await refuse(actor, error, { method: "DELETE", path })).toBeNull();
    }
    const body = toApiErrorBody(ownOrder());
    expect(attemptFromRefusal({ method: "DELETE", path, admin: undefined }, body)).toBeNull();
    expect(attemptFromRefusal({ method: "GET", path, admin: { userId: actor, permissions: [] } }, body)).toBeNull();
    expect(attemptFromRefusal({ method: "POST", path: "/api/v1/admin/unknown", admin: { userId: actor, permissions: [] } }, body)).toBeNull();
    expect(await rows()).toEqual([]);
  });

  it("limits an unreadable failure to the reveal routes", () => {
    const body = toApiErrorBody(new DomainError(500, "Internal Server Error", "refund_destination_unreadable"));
    const admin = { userId: "u", permissions: ["view-refund-destinations"] };
    expect(attemptFromRefusal({ method: "POST", path: `/api/v1/admin/orders/${ID}/refund/destination/reveal`, admin }, body)).toMatchObject({ outcome: "failed", reasonCode: "unreadable" });
    expect(attemptFromRefusal({ method: "POST", path: `/api/v1/admin/orders/${ID}/refund`, admin }, body)).toBeNull();
  });

  describe("flood cap", () => {
    const attemptOf = (actorUserId: string, n: number): AdminAttempt => ({
      actorUserId,
      action: "brand.delete",
      entityType: "brand",
      // Distinct records, so the dedupe never hides a refusal from the cap.
      entityId: `0190a1b2-c3d4-7e5f-8a9b-${String(n).padStart(12, "0")}`,
      outcome: "denied",
      reasonCode: "missing_permission",
      permissions: ["manage-brands"],
      method: "DELETE",
      route: "/api/v1/admin/brands/:id",
      correlationId: `req-${n}`,
    });
    const record = (attempt: AdminAttempt, now?: Date) => recordAdminAttempt({ db: fx.db, log, ...(now ? { now: () => now } : {}) }, attempt);
    const markers = async () => (await rows()).filter((row) => row.action === ATTEMPT_MARKER_ACTION);

    it("writes the 20th refusal, one marker for the 21st, nothing for the 22nd, and writes again in the next window", async () => {
      logs.length = 0;
      const actor = await fx.user();
      for (let n = 1; n <= ATTEMPT_CAP; n++) expect(await record(attemptOf(actor, n))).toBe("written");
      expect(await rows()).toHaveLength(ATTEMPT_CAP);
      expect(await record(attemptOf(actor, 21))).toBe("suppressed");
      expect(await markers()).toHaveLength(1);
      expect((await markers())[0]).toMatchObject({ outcome: "denied", change_summary: { windowHours: 24, cap: 20 }, correlation_id: "req-21" });
      expect(await record(attemptOf(actor, 22))).toBe("suppressed");
      expect(await markers()).toHaveLength(1);
      expect(await rows()).toHaveLength(ATTEMPT_CAP + 1);
      // Each skipped write is logged with the request id.
      expect(logs.filter((entry) => entry.message === "admin_attempt_not_recorded").map((entry) => [entry.fields.requestId, entry.fields.skipped])).toEqual([["req-21", "cap"], ["req-22", "cap"]]);
      // The window rolls over: the same admin is recorded again, and a new marker is allowed later.
      const later = new Date(Date.now() + ATTEMPT_CAP_WINDOW_MS + 60_000);
      expect(await record(attemptOf(actor, 23), later)).toBe("written");
      expect((await rows()).at(-1)).toMatchObject({ correlation_id: "req-23", outcome: "denied" });
    });

    it("is per actor: another admin's refusals are unaffected", async () => {
      const busy = await fx.user();
      const other = await fx.user();
      for (let n = 1; n <= ATTEMPT_CAP + 1; n++) await record(attemptOf(busy, n));
      expect(await record(attemptOf(other, 1))).toBe("written");
      expect((await rows()).filter((row) => row.change_summary.reasonCode === "missing_permission")).toHaveLength(ATTEMPT_CAP + 1);
    });

    it("keeps working as a refusal: a suppressed attempt still yields the attempt's normal answer path (no throw)", async () => {
      const actor = await fx.user();
      for (let n = 1; n <= ATTEMPT_CAP; n++) await record(attemptOf(actor, n));
      await expect(record(attemptOf(actor, 99))).resolves.toBe("suppressed");
    });
  });
});
