// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { eq } from "drizzle-orm";
import pg from "pg";
import { PERMISSION_KEYS } from "../../../shared/constants/permissions";
import { canonicalizeIranMobile, runSeeds } from "../../../server/database/seeds";
import * as schema from "../../../server/database/schema";

// Real-PostgreSQL seed contract. Like the schema suite it needs TEST_DATABASE_ADMIN_URL and is skipped without it.
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const suite = adminUrl ? describe : describe.skip;
const DB_NAME = `perfume_seed_test_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
let admin: pg.Client;
let pool: pg.Pool;
let db: ReturnType<typeof drizzle<typeof schema>>;

const urlFor = (database: string) => {
  const url = new URL(adminUrl!);
  url.pathname = `/${database}`;
  return url.toString();
};
const count = async (table: string) => Number((await pool.query(`SELECT count(*) FROM ${table}`)).rows[0].count);

describe("canonicalizeIranMobile", () => {
  it.each([
    ["09123456789", "+989123456789"],
    ["+98 912 345 6789", "+989123456789"],
    ["989123456789", "+989123456789"],
    ["۰۹۱۲۳۴۵۶۷۸۹", "+989123456789"],
  ])("normalizes %s", (input, expected) => expect(canonicalizeIranMobile(input)).toBe(expected));

  it.each(["", "12345", "08123456789", "+449123456789"])("rejects %s", (input) =>
    expect(canonicalizeIranMobile(input)).toBeNull(),
  );
});

suite("seeds", () => {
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

  it("seeds reference data, the super role with every permission, and the default admin", async () => {
    const report = await runSeeds(db, { DEFAULT_ADMIN_PHONE: "09123456789", DEFAULT_ADMIN_GIVEN_NAME: "Ada" });
    expect(report.applied).toEqual(["001-bottle-sizes", "002-default-admin"]);
    const sizes = await db.select().from(schema.bottleSizes);
    expect(sizes.map((s) => s.sizeMl).sort((a, b) => a - b)).toEqual([10, 20, 30, 50, 100]);
    expect(sizes.every((s) => s.enabled)).toBe(true);
    expect(await count("permissions")).toBe(PERMISSION_KEYS.length);
    expect(await count("role_permissions")).toBe(PERMISSION_KEYS.length);
    const importGrant = await pool.query("SELECT 1 FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.name = 'super' AND rp.permission_key = 'import-catalog'");
    expect(importGrant.rowCount).toBe(1);
    const blogGrant = await pool.query("SELECT 1 FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.name = 'super' AND rp.permission_key = 'manage-blog'");
    expect(blogGrant.rowCount).toBe(1);
    const [adminUser] = await db.select().from(schema.users).where(eq(schema.users.isDefaultAdmin, true));
    expect(adminUser).toMatchObject({ phoneE164: "+989123456789", givenName: "Ada", status: "active" });
    const roles = await pool.query(
      "SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $1",
      [adminUser!.id],
    );
    expect(roles.rows).toEqual([{ name: "super" }]);
  });

  it("never seeds products, taxonomy, reviews, FAQs or fees", async () => {
    for (const table of ["perfumes", "brands", "scent_notes", "occasions", "reviews", "faqs", "blog_categories", "blog_articles"]) {
      expect(await count(table), table).toBe(0);
    }
    const settings = await pool.query("SELECT * FROM shop_settings");
    expect(Object.values(settings.rows[0]).filter((v) => typeof v === "number" && v > 0 && v !== 1)).toEqual([]);
  });

  it("is idempotent and does not overwrite admin-managed changes or env changes", async () => {
    await pool.query("UPDATE bottle_sizes SET enabled = false WHERE size_ml = 100");
    await pool.query("UPDATE users SET given_name = 'Renamed' WHERE is_default_admin");
    await pool.query("INSERT INTO roles (name) VALUES ('support')");
    const report = await runSeeds(db, { DEFAULT_ADMIN_PHONE: "09350000000", DEFAULT_ADMIN_GIVEN_NAME: "Other" });
    expect(report.applied).toEqual([]);
    expect(report.skipped).toEqual(["001-bottle-sizes", "002-default-admin"]);
    expect((await pool.query("SELECT enabled FROM bottle_sizes WHERE size_ml = 100")).rows[0].enabled).toBe(false);
    const [adminUser] = await db.select().from(schema.users).where(eq(schema.users.isDefaultAdmin, true));
    expect(adminUser).toMatchObject({ phoneE164: "+989123456789", givenName: "Renamed" });
    expect(await count("users")).toBe(1);
    expect(await count("roles")).toBe(2);
    expect(await count("bottle_sizes")).toBe(5);
  });

  it("grants a newly added permission to super without touching other role assignments", async () => {
    // The state before the key existed: the super role's protection trigger is switched off only for this setup
    // (it refuses removing a super permission), and is back on when the seed runs.
    await pool.query("ALTER TABLE role_permissions DISABLE TRIGGER role_permissions_protect_super");
    await pool.query("DELETE FROM role_permissions WHERE permission_key = 'view-audit-log'");
    await pool.query("ALTER TABLE role_permissions ENABLE TRIGGER role_permissions_protect_super");
    await pool.query("DELETE FROM permissions WHERE key = 'view-audit-log'");
    await pool.query("INSERT INTO role_permissions (role_id, permission_key) SELECT id, 'view-users' FROM roles WHERE name = 'support'");
    await runSeeds(db, {});
    expect(await count("permissions")).toBe(PERMISSION_KEYS.length);
    expect(
      Number((await pool.query("SELECT count(*) FROM role_permissions WHERE permission_key = 'view-audit-log'")).rows[0].count),
    ).toBe(1);
    expect(
      Number((await pool.query("SELECT count(*) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.name = 'support'")).rows[0].count),
    ).toBe(1);
  });

  it("does not record the default-admin version when no phone is configured, so a later run can create it", async () => {
    await pool.query("DELETE FROM seed_versions WHERE version = '002-default-admin'");
    await pool.query("UPDATE users SET is_default_admin = false");
    const first = await runSeeds(db, {});
    expect(first.applied).toEqual([]);
    expect(first.warnings.join(" ")).toContain("DEFAULT_ADMIN_PHONE");
    const second = await runSeeds(db, { DEFAULT_ADMIN_PHONE: "09123456789" });
    expect(second.applied).toEqual(["002-default-admin"]);
    expect(await count("users")).toBe(1);
  });

  it("rejects an invalid default-admin phone without recording progress", async () => {
    await pool.query("DELETE FROM seed_versions WHERE version = '002-default-admin'");
    await pool.query("UPDATE users SET is_default_admin = false");
    await expect(runSeeds(db, { DEFAULT_ADMIN_PHONE: "12345" })).rejects.toThrow(/valid Iranian mobile/);
  });
});
