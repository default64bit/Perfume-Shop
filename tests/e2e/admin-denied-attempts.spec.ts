import dotenv from "dotenv";
import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// A refused admin attempt leaves one `denied` audit event (audit-log spec "Failed attempts are recorded safely"),
// through the real server: the admin, the registry action and entity, the route's uuid, the reason and required keys,
// the request id, and nothing from the body, query or headers; the same refusal repeats once; the answer is unchanged
// whether or not the record exists.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

let admin: AdminAccount;
let pool: pg.Pool;
let adminId: string;
let brandId: string;
const origin = () => new URL(process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000").origin;
const SAME_ORIGIN = { "sec-fetch-site": "same-origin", "content-type": "application/json" };
// A fresh admin per run, so the 15-minute dedupe and the 24-hour cap of an earlier run never hide an event.
const PHONE = `+98912555${String(7000 + Math.floor(Math.random() * 2999))}`;
const MISSING = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e";

test.beforeAll(async () => {
  admin = await createAdminAccount(PHONE, { permissions: ["view-products", "disable-users"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  adminId = (await pool.query("SELECT id FROM users WHERE phone_e164 = $1", [PHONE])).rows[0].id;
  brandId = (await pool.query("INSERT INTO brands (name_en, name_fa) VALUES ('E2E Denied Brand ' || gen_random_uuid(), 'برند') RETURNING id")).rows[0].id;
});
test.afterAll(async () => {
  await pool.query("DELETE FROM brands WHERE id = $1", [brandId]).catch(() => undefined);
  await pool?.end();
  await admin?.cleanup();
});

const denied = async (action: string) => (await pool.query("SELECT * FROM admin_audit_events WHERE actor_user_id = $1 AND action = $2 AND outcome = 'denied' ORDER BY created_at", [adminId, action])).rows;

test("a refused delete leaves one denied event with only the closed contents and the same answer for any record", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/en");
  const call = (id: string) => page.request.fetch(`${origin()}/api/v1/admin/brands/${id}?secretQuery=zzz-query`, { method: "DELETE", headers: { ...SAME_ORIGIN, "x-secret-header": "zzz-header" }, data: { secretBody: "zzz-body" } });
  const existing = await call(brandId);
  const missing = await call(MISSING);
  expect([existing.status(), missing.status()]).toEqual([403, 403]);
  expect(await existing.json()).toEqual(await missing.json());
  expect((await pool.query("SELECT count(*)::int AS n FROM brands WHERE id = $1", [brandId])).rows[0].n).toBe(1);

  const rows = await denied("brand.delete");
  expect(rows.map((row) => row.entity_id).sort()).toEqual([brandId, MISSING].sort());
  const [row] = rows;
  expect(row).toMatchObject({ entity_type: "brand", outcome: "denied", reason: null, change_summary: { reasonCode: "missing_permission", permissions: ["manage-brands"], method: "DELETE", route: "/api/v1/admin/brands/:id" } });
  expect(row.correlation_id).toBeTruthy();
  expect(Object.keys(row.change_summary).sort()).toEqual(["method", "permissions", "reasonCode", "route"]);
  expect(JSON.stringify(rows)).not.toMatch(/zzz-|view-products/);
  // Both refusals have the same stored shape.
  expect(Object.keys(rows[0]).sort()).toEqual(Object.keys(rows[1]).sort());
});

test("the same refusal repeated within the window writes once, and a non-uuid id is stored as null", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/en");
  const before = (await denied("brand.update")).length;
  for (let i = 0; i < 3; i++) {
    const response = await page.request.fetch(`${origin()}/api/v1/admin/brands/not-a-uuid`, { method: "PATCH", headers: SAME_ORIGIN, data: {} });
    expect(response.status()).toBe(403);
  }
  const rows = await denied("brand.update");
  expect(rows.length - before).toBeLessThanOrEqual(1);
  expect(rows.at(-1)?.entity_id).toBeNull();
  expect(rows.length).toBeGreaterThan(0);
});

test("a rule refusal is recorded with its own reason, and validation and not-found answers leave nothing", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/en");
  // Disabling your own account is refused by a business rule inside the transaction.
  const own = await page.request.fetch(`${origin()}/api/v1/admin/users/${adminId}/disable`, { method: "POST", headers: SAME_ORIGIN, data: { reason: "testing the rule" } });
  expect(own.status()).toBe(403);
  expect((await own.json()).data.code).toBe("own_account");
  const rows = await denied("user.disable");
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ entity_id: adminId, entity_type: "user", change_summary: { reasonCode: "own_account", permissions: ["disable-users"], method: "POST", route: "/api/v1/admin/users/:id/disable" } });
  expect((await pool.query("SELECT status FROM users WHERE id = $1", [adminId])).rows[0].status).toBe("active");
  // A well-formed request for a user that does not exist is a 404, and an invalid body a 400: neither is an audit event.
  const before = Number((await pool.query("SELECT count(*)::int AS n FROM admin_audit_events WHERE actor_user_id = $1", [adminId])).rows[0].n);
  expect((await page.request.fetch(`${origin()}/api/v1/admin/users/${MISSING}/disable`, { method: "POST", headers: SAME_ORIGIN, data: { reason: "testing the rule" } })).status()).toBe(404);
  expect((await page.request.fetch(`${origin()}/api/v1/admin/users/${MISSING}/disable`, { method: "POST", headers: SAME_ORIGIN, data: {} })).status()).toBe(400);
  expect(Number((await pool.query("SELECT count(*)::int AS n FROM admin_audit_events WHERE actor_user_id = $1", [adminId])).rows[0].n)).toBe(before);
});
