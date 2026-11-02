// @vitest-environment node
import { describe, expect, it } from "vitest";
import { adminAuditListQuerySchema } from "~~/shared/schemas/admin-audit-log";
import { buildAuditListUrlQuery, hasAuditFilters, parseAuditListUrl } from "~~/shared/utils/audit-list-url";

const ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

describe("audit list URL state", () => {
  it("reads every filter and rebuilds the same query", () => {
    const query = { q: "req_51d7b0aa", group: "sales", actor: ID, from: "2026-10-25", to: "2026-10-26", cursor: "abc_-" };
    const state = parseAuditListUrl(query);
    expect(state).toEqual(query);
    expect(buildAuditListUrlQuery(state)).toEqual(query);
  });

  it("accepts the System actor and trims the search", () => {
    expect(parseAuditListUrl({ actor: "system", q: "  req_1  " })).toEqual({ actor: "system", q: "req_1" });
  });

  it("drops invalid values: an unknown group, a bad actor, impossible days and a cursor that is not URL-safe", () => {
    expect(parseAuditListUrl({ group: "bogus", actor: "someone", from: "2026-13-40", to: "25-10-2026", cursor: "not valid!", q: "   " })).toEqual({});
    expect(parseAuditListUrl({ from: "2026-02-30" })).toEqual({});
  });

  it("takes the first of a repeated parameter and ignores unrelated keys", () => {
    expect(parseAuditListUrl({ group: ["catalog", "sales"], entityType: "order" })).toEqual({ group: "catalog" });
  });

  it("reads the entity chip only as a pair, with a valid type and a bounded id", () => {
    expect(parseAuditListUrl({ entityType: "order", entityId: ID })).toEqual({ entityType: "order", entityId: ID });
    expect(parseAuditListUrl({ entityType: "order" })).toEqual({});
    expect(parseAuditListUrl({ entityId: ID })).toEqual({});
    expect(parseAuditListUrl({ entityType: "Order", entityId: ID })).toEqual({});
    expect(parseAuditListUrl({ entityType: "x".repeat(65), entityId: ID })).toEqual({});
    expect(parseAuditListUrl({ entityType: "order", entityId: "x".repeat(129) })).toEqual({});
    expect(hasAuditFilters({ entityType: "order", entityId: ID })).toBe(true);
    expect(buildAuditListUrlQuery({ entityType: "order", entityId: ID })).toEqual({ entityType: "order", entityId: ID });
  });

  it("builds only what is set and tells filters from the cursor", () => {
    expect(buildAuditListUrlQuery({})).toEqual({});
    expect(hasAuditFilters({ cursor: "abc" })).toBe(false);
    expect(hasAuditFilters({ from: "2026-10-25" })).toBe(true);
  });

  it("validates the same rules on the server query", () => {
    expect(adminAuditListQuerySchema.safeParse({ group: "sales", actor: "system", from: "2026-10-25" }).success).toBe(true);
    for (const bad of [{ group: "bogus" }, { actor: "x" }, { from: "2026-13-40" }, { q: "" }, { q: "x".repeat(101) }]) expect(adminAuditListQuerySchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    expect(adminAuditListQuerySchema.parse({ q: "  req_1  " }).q).toBe("req_1");
  });
});
