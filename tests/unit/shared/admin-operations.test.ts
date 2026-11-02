// @vitest-environment node
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { ADMIN_OPERATIONS, findAdminOperation } from "~~/shared/constants/admin-operations";
import { auditReasonOf } from "~~/shared/constants/audit-reasons";

const root = join(__dirname, "../../..");
const adminApi = join(root, "server/api/v1/admin");
const walk = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).flatMap((entry) => (statSync(join(dir, entry)).isDirectory() ? walk(join(dir, entry)) : [join(dir, entry)])) : []);

/** `brands/[id].patch.ts` -> `PATCH brands/:id`; `users/index.post.ts` -> `POST users`. */
function operationKey(file: string): string | null {
  const match = /^(.*)\.(get|post|put|patch|delete)\.ts$/.exec(relative(adminApi, file));
  if (!match || match[2] === "get") return null;
  const pattern = match[1]!.replace(/\/index$/, "").replace(/^index$/, "").replace(/\[(\w+)\]/g, ":$1");
  return `${match[2]!.toUpperCase()} ${pattern}`;
}

describe("admin operation registry", () => {
  const handlers = [...new Set(walk(adminApi).map(operationKey).filter((key): key is string => key !== null))].sort();

  it("has an entry for every mutating admin route, and none for a route that does not exist", () => {
    expect(Object.keys(ADMIN_OPERATIONS).sort()).toEqual(handlers);
  });

  it("agrees with the guard-matrix endpoint list on the mutating handler files", () => {
    const matrix = readFileSync(join(root, "tests/e2e/admin-guard-matrix.spec.ts"), "utf8");
    const files = new Set([...matrix.matchAll(/file: "([^"]+)", method: "(POST|PUT|PATCH|DELETE)"/g)].map((m) => `${m[2]} ${m[1]!.replace(/\/index\.(post|put|patch|delete)\.ts$/, "").replace(/\.(post|put|patch|delete)\.ts$/, "").replace(/\[(\w+)\]/g, ":$1")}`));
    expect([...files].sort()).toEqual(handlers);
  });

  it("gives every entry an action, an entity type and, for an id route, a parameter that is in the pattern", () => {
    for (const [key, operation] of Object.entries(ADMIN_OPERATIONS)) {
      expect(operation.action, key).toMatch(/^[a-z_-]+\.[a-z_]+$/);
      expect(operation.entityType, key).toMatch(/^[a-z_]+$/);
      if (operation.idParam) expect(key, key).toContain(`:${operation.idParam}`);
    }
  });

  it("matches a concrete request to its pattern, preferring static segments", () => {
    expect(findAdminOperation("DELETE", "/api/v1/admin/brands/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b")).toMatchObject({ route: "/api/v1/admin/brands/:id", params: { id: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b" }, operation: { action: "brand.delete" } });
    expect(findAdminOperation("POST", "/api/v1/admin/notifications/read-all")?.operation.action).toBe("notification.mark_all_read");
    expect(findAdminOperation("POST", "/api/v1/admin/reconciliation-cases/bulk-no-funds")?.operation.action).toBe("reconciliation.bulk_resolve");
    expect(findAdminOperation("POST", "/api/v1/admin/orders/x/refund/destination/reveal")?.operation).toMatchObject({ action: "refund_destination.reveal", entityType: "order" });
    expect(findAdminOperation("PUT", "/api/v1/admin/shop-settings/delivery")?.operation.fixedId).toBe("1");
  });

  it("does not match a read, an unknown route or another prefix", () => {
    expect(findAdminOperation("GET", "/api/v1/admin/brands/x")).toBeNull();
    expect(findAdminOperation("POST", "/api/v1/admin/nothing")).toBeNull();
    expect(findAdminOperation("POST", "/api/v1/brands")).toBeNull();
  });
});

describe("audit reasons", () => {
  it("records each recordable refusal under its own reason, and only those", () => {
    expect(auditReasonOf(403, "forbidden")).toEqual({ reasonCode: "missing_permission", outcome: "denied" });
    for (const code of ["own_order", "own_review", "own_wallet", "own_account", "own_case", "super_required", "forbidden_section"]) expect(auditReasonOf(403, code)).toEqual({ reasonCode: code, outcome: "denied" });
    expect(auditReasonOf(409, "default_admin_protected")).toEqual({ reasonCode: "default_admin_protected", outcome: "denied" });
    expect(auditReasonOf(500, "refund_destination_unreadable")).toEqual({ reasonCode: "unreadable", outcome: "failed" });
  });

  it("does not record validation, not found, state conflicts, throttling or other server errors", () => {
    for (const [status, code] of [[401, "unauthenticated"], [404, "not_found"], [400, "validation_failed"], [409, "stale_version"], [409, "invalid_transition"], [422, "x"], [429, "rate_limited"], [500, "internal-error"], [500, "x"]] as const) expect(auditReasonOf(status, code), `${status} ${code}`).toBeNull();
    expect(auditReasonOf(403, undefined)).toBeNull();
    expect(auditReasonOf(403, "unknown_refusal")).toBeNull();
    expect(auditReasonOf(409, "forbidden")).toBeNull();
  });

  it("maps every 403 code the server throws, so a new refusal cannot be silently unrecorded", () => {
    const thrown = new Set<string>();
    for (const file of walk(join(root, "server"))) for (const match of readFileSync(file, "utf8").matchAll(/403, "Forbidden", "([a-z_]+)"/g)) thrown.add(match[1]!);
    expect([...thrown].filter((code) => auditReasonOf(403, code) === null)).toEqual([]);
    expect(thrown.size).toBeGreaterThan(5);
  });
});
