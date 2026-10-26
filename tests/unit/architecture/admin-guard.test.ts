// @vitest-environment node
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "../../..");
const adminApi = join(root, "server/api/v1/admin");

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

// `requireAdmin` is the guard of an admin's own state (inbox, notification settings), which carries no permission key.
const GUARD = /require(Any|All)?Permissions?\(|requireAdmin\(/;

// Admin API paths are intentionally not hidden: every handler must answer 401/403 itself.
describe("admin API guard (admin-shell spec)", () => {
  it("calls requirePermission in every handler under server/api/v1/admin", () => {
    const unguarded = walk(adminApi)
      .filter((file) => /\.(get|post|put|patch|delete)\.ts$/.test(file))
      .filter((file) => !GUARD.test(readFileSync(file, "utf8")))
      .map((file) => relative(root, file));
    expect(unguarded).toEqual([]);
  });

  it("calls requirePermission in every Audit log handler", () => {
    const handlers = walk(join(adminApi, "audit-log")).filter((file) => /\.(get|post|put|patch|delete)\.ts$/.test(file));
    expect(handlers.length).toBeGreaterThan(0);
    expect(handlers.filter((file) => !/requirePermission\(/.test(readFileSync(file, "utf8"))).map((file) => relative(root, file))).toEqual([]);
  });

  it("detects an unguarded handler (negative control)", () => {
    expect(GUARD.test("export default defineEventHandler(() => ({}))")).toBe(false);
    expect(GUARD.test('await requirePermission(event, "view-users")')).toBe(true);
  });

  it("accepts requireAnyPermission as a guard", () => {
    expect(GUARD.test('await requireAnyPermission(event, ["view-products", "manage-brands"])')).toBe(true);
  });

  it("accepts requireAllPermissions as a guard", () => {
    expect(GUARD.test('await requireAllPermissions(event, ["promote-admins", "manage-roles"])')).toBe(true);
  });
});
