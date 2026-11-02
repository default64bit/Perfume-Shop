// @vitest-environment node
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { PERMISSION_KEYS } from "../../shared/constants/permissions";
import { roleCreateSchema, roleListQuerySchema, roleSaveSchema, type RoleCreateBody, type RoleSaveBody } from "../../shared/schemas/admin-roles";
import { createRole, deleteRole, getAdminRole, listAdminRoles, listRoleOptions, saveRole } from "../../server/services/admin-roles.service";
import { resolveSession } from "../../server/services/session.service";
import { createAccessFactory } from "../fixtures/access-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the roles API (admin-roles spec): list order and counts, one role with
// members, create / save / delete with each error, the super role untouchable, prerequisites enforced
// by the server, stale versions, audit contents, concurrency, and a role edit taking effect on the
// holder's next request.
const ZERO = "00000000-0000-4000-8000-000000000000";

dbSuite("admin roles API", () => {
  const fx = useCatalogFixtures();
  const access = createAccessFactory(fx.q);
  let actorId: string;
  const ctx = () => ({ actorUserId: actorId });
  const deps = () => ({ db: fx.db });
  const list = (query: Partial<Parameters<typeof listAdminRoles>[1]> = {}) => listAdminRoles(deps(), { page: 1, ...query });
  const names = async (query?: Parameters<typeof list>[0]) => (await list(query)).items.map((item) => item.name);
  const failure = async (promise: Promise<unknown>) =>
    (await promise.then(() => null, (error: unknown) => error)) as { statusCode: number; data: { code: string; fieldErrors?: Record<string, string[]>; missing?: unknown; memberCount?: number; current?: Record<string, unknown> } } | null;
  // The handler parses the body first (trimming the name); the helper does the same.
  const create = (over: Partial<RoleCreateBody> = {}) => createRole(deps(), ctx(), roleCreateSchema.parse({ name: "Support", permissions: ["view-users"], ...over }));
  const save = (current: { updatedAt: string }, over: Partial<RoleSaveBody> = {}) =>
    saveRole(deps(), ctx(), (over as { id?: string }).id ?? (current as { id: string }).id, roleSaveSchema.parse({ name: "Support", permissions: ["view-users"], expectedUpdatedAt: current.updatedAt, ...over }));
  const audits = () => fx.q("SELECT * FROM admin_audit_events WHERE entity_type = 'role' ORDER BY created_at, id");
  const keysOf = async (roleId: string) => (await fx.q("SELECT permission_key FROM role_permissions WHERE role_id = $1 ORDER BY permission_key", [roleId])).map((r) => r.permission_key as string);

  beforeEach(async () => {
    // A migrated-only database has no permission catalog; the seed normally provides it.
    for (const key of PERMISSION_KEYS) await fx.q("INSERT INTO permissions (key) VALUES ($1) ON CONFLICT DO NOTHING", [key]);
    actorId = await fx.user();
  });
  afterEach(async () => {
    await fx.q("DELETE FROM auth_sessions");
    await fx.q("DELETE FROM user_roles");
    // The super role is protected by its triggers; a clean slate between tests switches them off for this one step.
    await fx.q("ALTER TABLE roles DISABLE TRIGGER roles_protect_super");
    await fx.q("ALTER TABLE role_permissions DISABLE TRIGGER role_permissions_protect_super");
    await fx.q("DELETE FROM roles");
    await fx.q("ALTER TABLE roles ENABLE TRIGGER roles_protect_super");
    await fx.q("ALTER TABLE role_permissions ENABLE TRIGGER role_permissions_protect_super");
  });

  describe("the options", () => {
    it("lists every role past one page, lean, the super role first and then names ignoring case", async () => {
      const superRole = await access.superRole();
      for (let i = 0; i < 22; i += 1) await access.role({ name: `Role ${String(i).padStart(2, "0")}` });
      const { items } = await listRoleOptions(deps());
      expect(items).toHaveLength(23);
      expect(items[0]).toEqual({ id: superRole.id, name: "super", isSuper: true });
      expect(items.slice(1, 3).map((item) => item.name)).toEqual(["Role 00", "Role 01"]);
      expect(Object.keys(items[1]!).sort()).toEqual(["id", "isSuper", "name"]);
    });
  });

  describe("the list", () => {
    it("puts the super role first, then names alphabetically ignoring case, then id", async () => {
      await access.superRole();
      for (const name of ["zeta", "Alpha", "beta", "Gamma"]) await access.role({ name });
      expect(await names()).toEqual(["super", "Alpha", "beta", "Gamma", "zeta"]);
    });

    it("counts permissions and members, and returns the item shape", async () => {
      const superRole = await access.superRole();
      const support = await access.role({ name: "Support", permissions: ["view-users", "view-orders", "moderate-reviews"] });
      await access.admin({ roles: [support.id] });
      await access.admin({ roles: [support.id, superRole.id] });
      const result = await list();
      expect(result).toMatchObject({ total: 2, page: 1, pageSize: 20 });
      expect(result.items[0]).toEqual({ id: superRole.id, name: "super", isSuper: true, permissionCount: PERMISSION_KEYS.length, memberCount: 1, updatedAt: expect.any(String) });
      expect(result.items[1]).toMatchObject({ id: support.id, name: "Support", isSuper: false, permissionCount: 3, memberCount: 2 });
    });

    it("pages by 20 and answers an empty page past the end with the real total", async () => {
      for (let i = 0; i < 25; i += 1) await access.role({ name: `Role ${String(i).padStart(2, "0")}` });
      expect([(await list({ page: 1 })).items.length, (await list({ page: 2 })).items.length]).toEqual([20, 5]);
      expect(await list({ page: 9 })).toMatchObject({ items: [], total: 25, page: 9 });
    });

    it("searches the name by contains, ignoring case, and treats % and _ literally", async () => {
      await access.role({ name: "Catalog manager" });
      await access.role({ name: "Support_team" });
      await access.role({ name: "Finance" });
      expect(await names({ q: "MANAGER" })).toEqual(["Catalog manager"]);
      expect(await names({ q: "_" })).toEqual(["Support_team"]);
      expect(await names({ q: "%" })).toEqual([]);
      expect(await names({ q: "nothing" })).toEqual([]);
      expect(roleListQuerySchema.parse({ q: " fin " })).toEqual({ page: 1, q: "fin" });
    });
  });

  describe("one role", () => {
    it("returns its permissions in catalog order and its members with name and phone", async () => {
      const role = await access.role({ name: "Support", permissions: ["moderate-reviews", "view-users", "view-orders"] });
      const nia = await access.admin({ roles: [role.id], givenName: "Nia", familyName: "Rad" });
      const zed = await access.admin({ roles: [role.id], givenName: "Zed" });
      const nameless = await access.admin({ roles: [role.id] });
      const detail = await getAdminRole(deps(), role.id);
      expect(detail.permissions).toEqual(["view-users", "view-orders", "moderate-reviews"]);
      expect(detail).toMatchObject({ id: role.id, name: "Support", isSuper: false, permissionCount: 3, memberCount: 3 });
      expect(detail.members).toEqual([
        { id: nameless.id, name: null, phoneE164: nameless.phone },
        { id: nia.id, name: "Nia Rad", phoneE164: nia.phone },
        { id: zed.id, name: "Zed", phoneE164: zed.phone },
      ]);
    });

    it("tells the requesting admin whether they hold the role and which of its permissions they hold only through it", async () => {
      const catalog = await access.role({ name: "Catalog", permissions: ["view-users", "view-roles", "manage-roles", "view-products"] });
      const support = await access.role({ name: "Support", permissions: ["view-users", "view-orders"] });
      const nobody = await access.user();
      const holder = await access.admin({ roles: [catalog.id] });
      const both = await access.admin({ roles: [catalog.id, support.id] });
      expect(await getAdminRole(deps(), catalog.id, nobody.id)).toMatchObject({ heldByYou: false, exclusiveToYou: [] });
      expect(await getAdminRole(deps(), catalog.id, holder.id)).toMatchObject({ heldByYou: true, exclusiveToYou: ["view-users", "view-roles", "manage-roles", "view-products"] });
      // View users also comes from Support, so only the rest would be lost.
      expect(await getAdminRole(deps(), catalog.id, both.id)).toMatchObject({ heldByYou: true, exclusiveToYou: ["view-roles", "manage-roles", "view-products"] });
      expect(await getAdminRole(deps(), catalog.id)).toMatchObject({ heldByYou: false, exclusiveToYou: [] });
      const superRole = await access.superRole();
      const owner = await access.admin({ roles: [catalog.id, superRole.id] });
      expect((await getAdminRole(deps(), catalog.id, owner.id)).exclusiveToYou).toEqual([]); // super holds everything anyway
    });

    it("answers 404 not_found for an unknown id, and describes the super role like any other", async () => {
      expect((await failure(getAdminRole(deps(), ZERO)))?.statusCode).toBe(404);
      const superRole = await access.superRole();
      expect(await getAdminRole(deps(), superRole.id)).toMatchObject({ isSuper: true, permissionCount: PERMISSION_KEYS.length });
    });
  });

  describe("the bodies", () => {
    const issue = (over: Record<string, unknown>) => {
      const result = roleCreateSchema.safeParse({ name: "Support", permissions: ["view-users"], ...over });
      return result.success ? null : result.error.issues.map((i) => `${i.path.join(".")}:${i.message}`);
    };

    it("accepts a name of 2 to 40 characters, trimmed, in any script, and an empty permission list", () => {
      expect(roleCreateSchema.parse({ name: "  پشتیبانی  ", permissions: [] })).toEqual({ name: "پشتیبانی", permissions: [] });
      expect(issue({ name: "ab" })).toBeNull();
      expect(issue({ name: "a".repeat(40) })).toBeNull();
    });

    it("rejects short and long names, unknown and repeated keys, and a missing version on save", () => {
      expect(issue({ name: "a" })).toEqual(["name:too_short"]);
      expect(issue({ name: "   " })).toEqual(["name:too_short"]);
      expect(issue({ name: "a".repeat(41) })).toEqual(["name:too_long"]);
      expect(issue({ permissions: ["view-users", "delete-users"] })).toEqual(["permissions.1:unknown"]);
      expect(issue({ permissions: ["view-users", "view-users"] })).toEqual(["permissions:duplicate"]);
      expect(issue({ permissions: undefined })).toEqual(["permissions:required"]);
      expect(roleSaveSchema.safeParse({ name: "Support", permissions: [] }).success).toBe(false);
    });
  });

  describe("create", () => {
    it("stores the trimmed name and permissions, and audits the name and the permissions", async () => {
      const created = await create({ name: "  Catalog manager  ", permissions: ["manage-product-prices", "edit-products", "view-products"] });
      expect(created).toMatchObject({ name: "Catalog manager", isSuper: false, permissionCount: 3, memberCount: 0, members: [] });
      expect(created.permissions).toEqual(["view-products", "edit-products", "manage-product-prices"]);
      const [event, ...rest] = await audits();
      expect(rest).toEqual([]);
      expect(event).toMatchObject({ action: "role.create", entity_type: "role", entity_id: created.id, actor_user_id: actorId, outcome: "success" });
      expect(event!.change_summary).toEqual({ name: "Catalog manager", permissions: ["view-products", "edit-products", "manage-product-prices"] });
    });

    it("answers 409 duplicate_name for the same name in any case or with spaces, on the name field", async () => {
      await create({ name: "Support" });
      for (const clash of ["support", "  SUPPORT ", "Support "]) {
        const error = await failure(create({ name: clash }));
        expect([error?.statusCode, error?.data.code, error?.data.fieldErrors], clash).toEqual([409, "duplicate_name", { name: ["duplicate_name"] }]);
      }
      expect((await list()).total).toBe(1);
      expect(await audits()).toHaveLength(1);
    });

    it("refuses Import catalog without View products with 422 permission_prerequisites naming view-products", async () => {
      const error = await failure(create({ permissions: ["import-catalog"] }));
      expect([error?.statusCode, error?.data.code, error?.data.missing]).toEqual([422, "permission_prerequisites", [{ key: "import-catalog", needs: "view-products" }]]);
      expect((await create({ permissions: ["import-catalog", "view-products"] })).permissions).toContain("import-catalog");
    });

    it("refuses a role missing a prerequisite with 422 permission_prerequisites listing the pairs, and writes nothing", async () => {
      const error = await failure(create({ permissions: ["manage-product-prices", "adjust-wallets", "view-orders"] }));
      expect([error?.statusCode, error?.data.code]).toEqual([422, "permission_prerequisites"]);
      expect(error?.data.missing).toEqual([
        { key: "manage-product-prices", needs: "edit-products" },
        { key: "adjust-wallets", needs: "view-wallets" },
      ]);
      expect((await list()).total).toBe(0);
    });

    it("rolls back when the audit event cannot be written", async () => {
      await expect(createRole(deps(), { actorUserId: ZERO }, { name: "Support", permissions: ["view-users"] })).rejects.toThrow();
      expect((await list()).total).toBe(0);
    });
  });

  describe("save", () => {
    it("writes only the difference, moves the version, and audits the rename with added and removed permissions", async () => {
      const created = await create({ name: "Support", permissions: ["view-users", "view-orders"] });
      await new Promise((resolve) => setTimeout(resolve, 5));
      const saved = await save(created, { name: "Customer care", permissions: ["view-users", "edit-users", "moderate-reviews"] });
      expect(saved).toMatchObject({ name: "Customer care", permissionCount: 3 });
      expect(saved.permissions).toEqual(["view-users", "edit-users", "moderate-reviews"]);
      expect(saved.updatedAt > created.updatedAt).toBe(true);
      expect(await keysOf(created.id)).toEqual(["edit-users", "moderate-reviews", "view-users"]);
      const events = await audits();
      expect(events.map((e) => e.action)).toEqual(["role.create", "role.update"]);
      expect(events[1]!.change_summary).toEqual({ name: { from: "Support", to: "Customer care" }, added: ["edit-users", "moderate-reviews"], removed: ["view-orders"] });
    });

    it("moves the version for a change of permissions alone, and leaves the name out of that audit", async () => {
      const created = await create({ permissions: ["view-users"] });
      await new Promise((resolve) => setTimeout(resolve, 5));
      const saved = await save(created, { permissions: ["view-users", "view-roles"] });
      expect(saved.updatedAt > created.updatedAt).toBe(true);
      expect((await audits())[1]!.change_summary).toEqual({ added: ["view-roles"], removed: [] });
    });

    it("treats a save that changes nothing as no change: no write, no new version, no audit event", async () => {
      const created = await create();
      expect((await save(created)).updatedAt).toBe(created.updatedAt);
      expect(await audits()).toHaveLength(1);
    });

    it("refuses missing prerequisites with 422 and changes nothing", async () => {
      const created = await create({ permissions: ["view-products", "edit-products"] });
      const error = await failure(save(created, { permissions: ["edit-products"] })); // dropping View products while Edit stays
      expect([error?.statusCode, error?.data.code, error?.data.missing]).toEqual([422, "permission_prerequisites", [{ key: "edit-products", needs: "view-products" }]]);
      expect(await keysOf(created.id)).toEqual(["edit-products", "view-products"]);
    });

    it("answers 409 stale_version with the current role for an old version, and 404 for an unknown one", async () => {
      const created = await create();
      await save(created, { name: "Renamed" });
      const error = await failure(save(created, { name: "Other" }));
      expect([error?.statusCode, error?.data.code]).toEqual([409, "stale_version"]);
      expect(error?.data.current).toMatchObject({ id: created.id, name: "Renamed", permissions: ["view-users"], members: [] });
      expect((await failure(saveRoleAt(ZERO, created)))?.statusCode).toBe(404);
    });

    it("answers 409 duplicate_name when the new name belongs to another role", async () => {
      await create({ name: "Taken" });
      const mine = await create({ name: "Mine" });
      expect((await failure(save(mine, { name: " taken " })))?.data.code).toBe("duplicate_name");
      expect((await getAdminRole(deps(), mine.id)).name).toBe("Mine");
    });

    it("never changes the super role: 409 super_role_protected for any body, and nothing is written", async () => {
      const superRole = await access.superRole();
      const detail = await getAdminRole(deps(), superRole.id);
      for (const over of [{ name: "owner" }, { permissions: [] }, { name: "super", permissions: [...PERMISSION_KEYS] }]) {
        const error = await failure(saveRoleAt(superRole.id, detail, { permissions: [...PERMISSION_KEYS], ...over }));
        expect([error?.statusCode, error?.data.code], JSON.stringify(over)).toEqual([409, "super_role_protected"]);
      }
      expect(await getAdminRole(deps(), superRole.id)).toMatchObject({ name: "super", permissionCount: PERMISSION_KEYS.length });
      expect(await audits()).toEqual([]);
    });

    it("rolls back when the audit event cannot be written", async () => {
      const created = await create({ permissions: ["view-users"] });
      await expect(saveRole(deps(), { actorUserId: ZERO }, created.id, { name: "X2", permissions: ["view-users", "view-roles"], expectedUpdatedAt: created.updatedAt })).rejects.toThrow();
      expect(await getAdminRole(deps(), created.id)).toMatchObject({ name: "Support", permissionCount: 1 });
    });
  });

  describe("delete", () => {
    it("removes a role nobody holds, with its permission rows, and audits the name and permissions", async () => {
      const created = await create({ name: "Temp", permissions: ["view-users", "view-roles"] });
      await deleteRole(deps(), ctx(), created.id, created.updatedAt);
      expect(await fx.q("SELECT 1 FROM roles WHERE id = $1", [created.id])).toEqual([]);
      expect(await keysOf(created.id)).toEqual([]);
      const [, event] = await audits();
      expect(event).toMatchObject({ action: "role.delete", entity_id: created.id });
      expect(event!.change_summary).toEqual({ name: "Temp", permissions: ["view-users", "view-roles"] });
    });

    it("is refused while any account holds the role: 409 in_use with the member count; free again once they are moved", async () => {
      const created = await create();
      const a = await access.admin({ roles: [created.id] });
      const b = await access.admin({ roles: [created.id] });
      const error = await failure(deleteRole(deps(), ctx(), created.id, created.updatedAt));
      expect([error?.statusCode, error?.data.code, error?.data.memberCount]).toEqual([409, "in_use", 2]);
      expect(await fx.q("SELECT 1 FROM roles WHERE id = $1", [created.id])).toHaveLength(1);
      await fx.q("DELETE FROM user_roles WHERE user_id = ANY($1)", [[a.id, b.id]]);
      await deleteRole(deps(), ctx(), created.id, created.updatedAt);
      expect(await fx.q("SELECT 1 FROM roles WHERE id = $1", [created.id])).toEqual([]);
    });

    it("never deletes the super role, and answers 409 stale_version or 404 as for a save", async () => {
      const superRole = await access.superRole();
      const detail = await getAdminRole(deps(), superRole.id);
      expect((await failure(deleteRole(deps(), ctx(), superRole.id, detail.updatedAt)))?.data.code).toBe("super_role_protected");
      expect(await fx.q("SELECT 1 FROM roles WHERE is_super")).toHaveLength(1);
      const created = await create();
      await save(created, { name: "Moved on" });
      expect((await failure(deleteRole(deps(), ctx(), created.id, created.updatedAt)))?.data.code).toBe("stale_version");
      expect((await failure(deleteRole(deps(), ctx(), ZERO, created.updatedAt)))?.statusCode).toBe(404);
    });

    it("rolls back when the audit event cannot be written", async () => {
      const created = await create();
      await expect(deleteRole(deps(), { actorUserId: ZERO }, created.id, created.updatedAt)).rejects.toThrow();
      expect(await fx.q("SELECT 1 FROM roles WHERE id = $1", [created.id])).toHaveLength(1);
    });
  });

  describe("concurrency", () => {
    it("lets exactly one of two saves with the same version win; the other is stale_version", async () => {
      for (let round = 0; round < 4; round += 1) {
        const created = await create({ name: `Race ${round}`, permissions: ["view-users"] });
        const results = await Promise.allSettled([save(created, { name: `Race ${round}`, permissions: ["view-users", "view-roles"] }), save(created, { name: `Race ${round}`, permissions: ["view-users", "view-orders"] })]);
        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
        const lost = results.find((r): r is PromiseRejectedResult => r.status === "rejected")!;
        expect(lost.reason).toMatchObject({ statusCode: 409, data: { code: "stale_version" } });
        expect((await keysOf(created.id)).length).toBe(2);
      }
    });

    it("a role delete racing an assignment either deletes it (the assignment fails) or is refused as in use, never both", async () => {
      for (let round = 0; round < 6; round += 1) {
        const created = await create({ name: `Held ${round}` });
        const holder = await access.user();
        const results = await Promise.allSettled([deleteRole(deps(), ctx(), created.id, created.updatedAt), (fx.db.$client as pg.Pool).query("INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)", [holder.id, created.id])]);
        const roleLeft = (await fx.q("SELECT 1 FROM roles WHERE id = $1", [created.id])).length === 1;
        const assigned = (await fx.q("SELECT 1 FROM user_roles WHERE role_id = $1", [created.id])).length === 1;
        expect(roleLeft || !assigned, `round ${round}: a deleted role has no holder`).toBe(true);
        if (results[0]!.status === "rejected") expect((results[0] as PromiseRejectedResult).reason).toMatchObject({ data: { code: "in_use" } });
        await fx.q("DELETE FROM user_roles WHERE role_id = $1", [created.id]);
      }
    });
  });

  describe("taking effect", () => {
    it("applies a role edit to every holder on their next request, without revoking a session", async () => {
      const created = await create({ name: "Support", permissions: ["view-users", "view-orders"] });
      const holder = await access.admin({ roles: [created.id] });
      const other = await access.admin({ roles: [created.id] });
      const now = new Date();
      const token = "a".repeat(64);
      const tokenHash = createHash("sha256").update(token).digest("hex");
      for (const userId of [holder.id, other.id]) {
        await fx.q("INSERT INTO auth_sessions (user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES ($1, $2, $3, $4)", [userId, userId === holder.id ? tokenHash : `${userId}`.padEnd(64, "0"), new Date(now.getTime() + 600_000), new Date(now.getTime() + 3_600_000)]);
      }
      const read = async () => (await resolveSession(tokenHash, { db: fx.db, now: () => now }))!;
      expect((await read()).permissions).toEqual(["view-orders", "view-users"]);
      await save(created, { permissions: ["view-users"] });
      expect((await read()).permissions).toEqual(["view-users"]); // the very next resolution
      const refreshed = await getAdminRole(deps(), created.id);
      await save(refreshed, { permissions: ["view-users", "view-roles", "manage-roles"] });
      expect((await read()).permissions).toEqual(["manage-roles", "view-roles", "view-users"]);
      expect((await fx.q("SELECT count(*)::int AS n FROM auth_sessions WHERE revoked_at IS NOT NULL"))[0]!.n).toBe(0);
    });
  });

  /** A save addressed to a specific role id (the super role, or an unknown one). */
  function saveRoleAt(id: string, current: { updatedAt: string }, over: Partial<RoleSaveBody> = {}) {
    return saveRole(deps(), ctx(), id, { name: "Support", permissions: ["view-users"], expectedUpdatedAt: current.updatedAt, ...over });
  }
});
