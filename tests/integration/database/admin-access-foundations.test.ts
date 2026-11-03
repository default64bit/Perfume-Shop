// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { PERMISSION_KEYS } from "../../../shared/constants/permissions";
import { runSeeds } from "../../../server/database/seeds";
import * as schema from "../../../server/database/schema";
import { permissionKeysForUser } from "../../../server/repositories/auth-sessions.repository";
import { createAccessFactory } from "../../fixtures/access-factory";
import { createDiscountFactory } from "../../fixtures/discount-factory";

// Real-PostgreSQL contract for the foundations of the admin Discounts, Users and Roles effort: the
// migration's indexes, the role-name collision check, the super-role protection trigger, the seed
// after the trigger, the actor's super flag, and the test factories.
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const suite = adminUrl ? describe : describe.skip;
const DB_NAME = `perfume_access_test_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
let admin: pg.Client;
let pool: pg.Pool;
let db: ReturnType<typeof drizzle<typeof schema>>;

const urlFor = (database: string) => {
  const url = new URL(adminUrl!);
  url.pathname = `/${database}`;
  return url.toString();
};
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows;
const rejection = async (promise: Promise<unknown>) => (await promise.then(() => null, (error: unknown) => error)) as { code?: string; message: string } | null;
// One factory for the file: its phone numbers are unique per instance.
const shared = createAccessFactory(q);
const factory = () => shared;

suite("admin access foundations", () => {
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE "${DB_NAME}"`);
    pool = new pg.Pool({ connectionString: urlFor(DB_NAME) });
    // The forced DROP DATABASE in teardown can terminate a connection that is still closing (57P01); without a
    // listener that error is unhandled and fails the whole run.
    pool.on("error", () => {});
    db = drizzle(pool, { schema, casing: "snake_case" });
    await migrate(db, { migrationsFolder: "server/database/migrations" });
  }, 60_000);
  afterAll(async () => {
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${DB_NAME}" WITH (FORCE)`);
    await admin?.end();
  }, 30_000);

  describe("the migration", () => {
    it("creates the three indexes", async () => {
      const defs = Object.fromEntries((await q("SELECT indexname, indexdef FROM pg_indexes WHERE indexname = ANY($1)", [["users_created_idx", "roles_name_normalized_unique", "discount_reservations_code_status_idx"]])).map((r) => [r.indexname, r.indexdef as string]));
      expect(Object.keys(defs).sort()).toEqual(["discount_reservations_code_status_idx", "roles_name_normalized_unique", "users_created_idx"]);
      expect(defs.users_created_idx).toMatch(/created_at DESC.*id DESC/);
      expect(defs.roles_name_normalized_unique).toMatch(/UNIQUE.*lower\(btrim\(name\)\)/);
      expect(defs.discount_reservations_code_status_idx).toMatch(/\(discount_code_id, status\)/);
    });

    it("makes role names unique ignoring case and surrounding spaces", async () => {
      await q("INSERT INTO roles (name) VALUES ('Support')");
      for (const clash of ["support", "  SUPPORT ", "Support "]) {
        expect((await rejection(pool.query("INSERT INTO roles (name) VALUES ($1)", [clash])))?.code, clash).toBe("23505");
      }
      await q("INSERT INTO roles (name) VALUES ('Support team')"); // a different name is fine
      await q("DELETE FROM roles WHERE name IN ('Support', 'Support team')");
    });

    it("first checks that no existing role names collide after trimming and lower-casing", async () => {
      const sql = readFileSync("server/database/migrations/0012_admin-discounts-users-roles.sql", "utf8");
      const check = sql.split("--> statement-breakpoint")[0]!;
      expect(check).toMatch(/DO \$\$/);
      await q("DROP INDEX roles_name_normalized_unique");
      try {
        await q("INSERT INTO roles (name) VALUES ('Catalog'), (' catalog ')");
        const failure = await rejection(pool.query(check));
        expect(failure?.code).toBe("23505");
        expect(failure?.message).toContain("catalog");
        await q("DELETE FROM roles WHERE name = ' catalog '");
        expect(await rejection(pool.query(check))).toBeNull(); // no collision left: the check passes
      } finally {
        await q("DELETE FROM roles WHERE lower(btrim(name)) = 'catalog'");
        await q('CREATE UNIQUE INDEX "roles_name_normalized_unique" ON "roles" USING btree (lower(btrim("name")))');
      }
    });
  });

  describe("super role protection", () => {
    it("refuses deleting, renaming or unflagging the super role", async () => {
      const f = factory();
      const { id } = await f.superRole();
      expect((await rejection(pool.query("DELETE FROM roles WHERE id = $1", [id])))?.message).toContain("cannot be deleted");
      expect((await rejection(pool.query("UPDATE roles SET name = 'owner' WHERE id = $1", [id])))?.message).toContain("cannot be renamed");
      expect((await rejection(pool.query("UPDATE roles SET is_super = false WHERE id = $1", [id])))?.message).toContain("cannot be renamed");
      expect((await rejection(pool.query("DELETE FROM roles WHERE is_super")))?.code).toBe("23000");
      expect(await q("SELECT name, is_super FROM roles WHERE id = $1", [id])).toEqual([{ name: "super", is_super: true }]);
    });

    it("refuses deleting or changing any of the super role's permission rows, but still allows inserting one", async () => {
      const f = factory();
      const { id } = await f.superRole();
      const before = Number((await q("SELECT count(*) FROM role_permissions WHERE role_id = $1", [id]))[0].count);
      expect(before).toBe(PERMISSION_KEYS.length);
      expect((await rejection(pool.query("DELETE FROM role_permissions WHERE role_id = $1 AND permission_key = 'view-users'", [id])))?.message).toContain("cannot be removed");
      expect((await rejection(pool.query("DELETE FROM role_permissions WHERE role_id = $1", [id])))?.code).toBe("23000");
      expect((await rejection(pool.query("UPDATE role_permissions SET permission_key = 'view-orders' WHERE role_id = $1 AND permission_key = 'view-users'", [id])))?.code).toBe("23000");
      expect(Number((await q("SELECT count(*) FROM role_permissions WHERE role_id = $1", [id]))[0].count)).toBe(before);
      // A key added to the catalog later is still granted by an insert.
      await q("INSERT INTO permissions (key) VALUES ('future-key')");
      await q("INSERT INTO role_permissions (role_id, permission_key) VALUES ($1, 'future-key')", [id]);
      expect(Number((await q("SELECT count(*) FROM role_permissions WHERE role_id = $1", [id]))[0].count)).toBe(before + 1);
      // Clean up the simulated key (the trigger refuses removing it, so it is switched off for this one step).
      await q("ALTER TABLE role_permissions DISABLE TRIGGER role_permissions_protect_super");
      await q("DELETE FROM role_permissions WHERE permission_key = 'future-key'");
      await q("ALTER TABLE role_permissions ENABLE TRIGGER role_permissions_protect_super");
      await q("DELETE FROM permissions WHERE key = 'future-key'");
    });

    it("leaves every other role free: rename, change permissions, delete with its permission rows", async () => {
      const f = factory();
      const custom = await f.role({ name: "Temp role", permissions: ["view-users", "view-orders"] });
      await q("UPDATE roles SET name = 'Renamed role' WHERE id = $1", [custom.id]);
      await q("DELETE FROM role_permissions WHERE role_id = $1 AND permission_key = 'view-orders'", [custom.id]);
      expect(Number((await q("SELECT count(*) FROM role_permissions WHERE role_id = $1", [custom.id]))[0].count)).toBe(1);
      await q("DELETE FROM roles WHERE id = $1", [custom.id]); // cascades the remaining permission row
      expect(await q("SELECT 1 FROM roles WHERE id = $1", [custom.id])).toEqual([]);
      expect(Number((await q("SELECT count(*) FROM role_permissions WHERE role_id = $1", [custom.id]))[0].count)).toBe(0);
    });
  });

  describe("the seed after the trigger", () => {
    it("still runs, and still grants every key (a newly added one included) to super", async () => {
      const report = await runSeeds(db, { DEFAULT_ADMIN_PHONE: "09123456789" });
      expect(report.applied).toContain("002-default-admin");
      const [superRole] = await q("SELECT id FROM roles WHERE is_super");
      const granted = (await q("SELECT permission_key FROM role_permissions WHERE role_id = $1", [superRole.id])).map((r) => r.permission_key as string).sort();
      expect(granted).toEqual([...PERMISSION_KEYS].sort());
      // Re-running is a no-op that still succeeds with the trigger in place.
      await expect(runSeeds(db, {})).resolves.toMatchObject({ applied: [] });
    });
  });

  describe("the actor's super flag", () => {
    it("is read from the role memberships joined to the super flag, and only a super membership counts", async () => {
      const f = factory();
      const shopper = await f.user();
      const custom = await f.admin({ permissions: ["view-users"] });
      const both = await f.admin({ permissions: ["view-orders"] });
      await f.assign(both.id, (await f.superRole()).id);
      const owner = await f.superAdmin();
      expect(await permissionKeysForUser(db, shopper.id)).toEqual({ hasRole: false, isSuper: false, keys: [] });
      expect(await permissionKeysForUser(db, custom.id)).toEqual({ hasRole: true, isSuper: false, keys: ["view-users"] });
      expect((await permissionKeysForUser(db, both.id)).isSuper).toBe(true);
      expect(await permissionKeysForUser(db, owner.id)).toMatchObject({ hasRole: true, isSuper: true });
      // Demotion takes effect on the next read: nothing is cached.
      await q("DELETE FROM user_roles WHERE user_id = $1", [owner.id]);
      expect(await permissionKeysForUser(db, owner.id)).toEqual({ hasRole: false, isSuper: false, keys: [] });
    });
  });

  describe("the factories", () => {
    it("build shoppers, admins, roles, the default admin and discounts that satisfy every constraint", async () => {
      const f = factory();
      const d = createDiscountFactory(q);
      const shopper = await f.user({ givenName: "Nia", familyName: "Rad", status: "disabled" });
      const support = await f.role({ name: "Support", permissions: ["view-users", "view-orders"] });
      const supportAdmin = await f.admin({ roles: [support.id] });
      await q("UPDATE users SET is_default_admin = false"); // the seed test above created the one default admin
      const owner = await f.defaultAdmin();
      expect((await q("SELECT status, given_name FROM users WHERE id = $1", [shopper.id]))[0]).toEqual({ status: "disabled", given_name: "Nia" });
      expect((await q("SELECT is_default_admin FROM users WHERE id = $1", [owner.id]))[0].is_default_admin).toBe(true);
      expect((await permissionKeysForUser(db, supportAdmin.id)).keys).toEqual(["view-orders", "view-users"]);

      const code = await d.discount({ percentage: 25, maxRedemptions: 2, minSubtotalToman: 500_000, createdBy: owner.id });
      const other = await f.user();
      await d.reservation({ discountCodeId: code.id, userId: shopper.id });
      await d.reservation({ discountCodeId: code.id, userId: other.id, status: "consumed" });
      const released = await f.user();
      await d.reservation({ discountCodeId: code.id, userId: released.id, status: "released" });
      expect((await q("SELECT used_count, percentage FROM discount_codes WHERE id = $1", [code.id]))[0]).toEqual({ used_count: 2, percentage: 25 });
      expect((await q("SELECT status, count(*)::int AS n FROM discount_reservations WHERE discount_code_id = $1 GROUP BY status ORDER BY status::text", [code.id]))).toEqual([
        { status: "consumed", n: 1 },
        { status: "released", n: 1 },
        { status: "reserved", n: 1 },
      ]);
      // The new index serves the usage count per code and status.
      expect((await q("SELECT indexname FROM pg_indexes WHERE tablename = 'discount_reservations' AND indexname = 'discount_reservations_code_status_idx'")).length).toBe(1);
    });
  });
});
