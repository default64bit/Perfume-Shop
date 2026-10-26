import dotenv from "dotenv";
import pg from "pg";
import type { APIRequestContext, Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { removeTestAccount, signInThroughApi } from "./support/profile-session";
import { expect, test } from "./support/test";

// The guard matrix of the admin Discounts, Users and Roles effort (plan "Test plan"), through the real
// server: every new endpoint answers a guest 401, a signed-in shopper 403 and an admin without the keys
// 403; an admin holding exactly the endpoint's keys is let past the guard; every mutation answers a
// foreign or missing Origin 403 `csrf_rejected`; and every answer, refusals included, is `private,
// no-store`. The account rules (own account, super, default admin, the super role) are checked over
// HTTP, and the pages answer the admin 404 without their permission. (The one-key-alone cases and the
// multi-key combinations are in admin-guard-matrix.spec.ts.)
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial", timeout: 120_000 });

const ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const SHOPPER_PHONE = "+989125550331";
const TAG = `e2egrd${Date.now()}`;
const PHONE_BASE = 9_180_000_000 + (Date.now() % 1_000_000) * 10;
const STALE = "2020-01-01T00:00:00.000Z";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
interface Endpoint {
  name: string;
  method: Method;
  url: string;
  body?: unknown;
  /** Every key the endpoint needs (an admin holding exactly these is let past). */
  keys: string[];
  /** Reads that exist answer 200 to a key-holder; the rest answer their own lookup or validation. */
  ok?: true;
}
// A mutation is sent an invalid body or an unknown id, so a key-holder is refused by validation or lookup and nothing changes.
const endpoints = (ownId: string): Endpoint[] => [
  { name: "discounts list", method: "GET", url: "/api/v1/admin/discounts", keys: ["manage-discounts"], ok: true },
  { name: "discount create", method: "POST", url: "/api/v1/admin/discounts", body: {}, keys: ["manage-discounts"] },
  { name: "discount save", method: "PUT", url: `/api/v1/admin/discounts/${ID}`, body: {}, keys: ["manage-discounts"] },
  { name: "discount enable", method: "POST", url: `/api/v1/admin/discounts/${ID}/enable`, body: { expectedUpdatedAt: STALE }, keys: ["manage-discounts"] },
  { name: "discount disable", method: "POST", url: `/api/v1/admin/discounts/${ID}/disable`, body: { expectedUpdatedAt: STALE }, keys: ["manage-discounts"] },
  { name: "discount delete", method: "DELETE", url: `/api/v1/admin/discounts/${ID}?expectedUpdatedAt=${STALE}`, keys: ["manage-discounts"] },
  { name: "roles list", method: "GET", url: "/api/v1/admin/roles", keys: ["view-roles"], ok: true },
  { name: "one role", method: "GET", url: `/api/v1/admin/roles/${ID}`, keys: ["view-roles"] },
  { name: "role create", method: "POST", url: "/api/v1/admin/roles", body: {}, keys: ["manage-roles"] },
  { name: "role save", method: "PUT", url: `/api/v1/admin/roles/${ID}`, body: {}, keys: ["manage-roles"] },
  { name: "role delete", method: "DELETE", url: `/api/v1/admin/roles/${ID}?expectedUpdatedAt=${STALE}`, keys: ["manage-roles"] },
  { name: "users list", method: "GET", url: "/api/v1/admin/users", keys: ["view-users"], ok: true },
  { name: "one user", method: "GET", url: `/api/v1/admin/users/${ownId}`, keys: ["view-users"], ok: true },
  { name: "role lookup", method: "GET", url: "/api/v1/admin/options/roles", keys: ["view-users"], ok: true },
  { name: "user create", method: "POST", url: "/api/v1/admin/users", body: { phone: "abc" }, keys: ["create-users"] },
  { name: "user names", method: "PATCH", url: `/api/v1/admin/users/${ID}`, body: {}, keys: ["edit-users"] },
  { name: "user disable", method: "POST", url: `/api/v1/admin/users/${ID}/disable`, body: {}, keys: ["disable-users"] },
  { name: "user enable", method: "POST", url: `/api/v1/admin/users/${ID}/enable`, body: {}, keys: ["disable-users"] },
  { name: "user roles", method: "PUT", url: `/api/v1/admin/users/${ID}/roles`, body: {}, keys: ["manage-roles"] },
  { name: "user demote", method: "POST", url: `/api/v1/admin/users/${ID}/demote`, body: {}, keys: ["demote-admins", "manage-roles"] },
];
const MUTATIONS = (ownId: string) => endpoints(ownId).filter((endpoint) => endpoint.method !== "GET");

let superAdmin: AdminAccount;
let outsider: AdminAccount;
let manager: AdminAccount; // every key of the effort, but not super
const holders = new Map<string, AdminAccount>();
let pool: pg.Pool;
let ownId = "";
let defaultAdminId = "";
let ownDefaultAdmin = false;
let superRoleId = "";
let plainRoleId = "";
const userIds: string[] = [];
const roleIds: string[] = [];
const ids: Record<string, string> = {};

const keySets = () => [...new Set(endpoints(ID).map((endpoint) => endpoint.keys.join("+")))];

async function user(key: string, given: string, status = "active") {
  const row = await pool.query("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name, status) VALUES ($1, now(), $2, 'Guard', $3) RETURNING id", [`+98${PHONE_BASE + userIds.length}`, `${TAG} ${given}`, status]);
  userIds.push(row.rows[0].id as string);
  ids[key] = row.rows[0].id as string;
  return ids[key]!;
}

test.beforeAll(async () => {
  superAdmin = await createAdminAccount("+989125550332");
  outsider = await createAdminAccount("+989125550333", { permissions: ["view-orders"] });
  manager = await createAdminAccount("+989125550334", {
    permissions: ["view-users", "create-users", "edit-users", "disable-users", "promote-admins", "demote-admins", "view-roles", "manage-roles", "manage-discounts"],
  });
  for (const [index, set] of keySets().entries()) holders.set(set, await createAdminAccount(`+98912555${String(5100 + index)}`, { permissions: set.split("+") }));
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const idOf = async (phone: string) => String((await pool.query("SELECT id FROM users WHERE phone_e164 = $1", [phone])).rows[0].id);
  ownId = await idOf("+989125550332");
  superRoleId = String((await pool.query("SELECT id FROM roles WHERE is_super")).rows[0].id);
  plainRoleId = String((await pool.query("INSERT INTO roles (name) VALUES ($1) RETURNING id", [`${TAG} Plain`])).rows[0].id);
  roleIds.push(plainRoleId);
  await user("shopper", "Shopper");
  await user("boss", "Boss");
  await user("worker", "Worker");
  await pool.query("INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)", [ids.boss, superRoleId]);
  await pool.query("INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)", [ids.worker, plainRoleId]);
  // The shop has one default admin; borrow the real one, or make one for the run.
  const existing = await pool.query("SELECT id FROM users WHERE is_default_admin");
  if (existing.rows[0]) defaultAdminId = String(existing.rows[0].id);
  else {
    defaultAdminId = await user("default", "Owner");
    ownDefaultAdmin = true;
    await pool.query("UPDATE users SET is_default_admin = true WHERE id = $1", [defaultAdminId]);
    await pool.query("INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)", [defaultAdminId, superRoleId]);
  }
});
test.afterAll(async () => {
  await removeTestAccount(SHOPPER_PHONE);
  const tagged = (await pool.query("SELECT id FROM users WHERE given_name LIKE $1", [`${TAG}%`])).rows.map((row) => String(row.id));
  const everyone = [...new Set([...userIds, ...tagged])];
  await pool?.query("DELETE FROM auth_sessions WHERE user_id = ANY($1)", [everyone]);
  await pool?.query("DELETE FROM user_roles WHERE user_id = ANY($1)", [everyone]);
  await pool?.query("DELETE FROM roles WHERE id = ANY($1)", [roleIds]);
  for (const id of everyone) await pool?.query("DELETE FROM users WHERE id = $1", [id]).catch(() => undefined);
  await pool?.end();
  for (const account of [superAdmin, outsider, manager, ...holders.values()]) await account?.cleanup();
});

// A browser marks its own calls `Sec-Fetch-Site: same-origin` (the guard's first check; the configured site URL may differ from the test server's).
const SAME_ORIGIN = { "sec-fetch-site": "same-origin" };
const origin = () => new URL(process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000").origin;
type Call = { status: number; cacheControl: string | null; code: string | null };

async function send(request: APIRequestContext, endpoint: Pick<Endpoint, "method" | "url" | "body">, headers: Record<string, string> = {}): Promise<Call> {
  const mutating = endpoint.method !== "GET";
  const response = await request.fetch(`${origin()}${endpoint.url}`, {
    method: endpoint.method,
    headers: { "content-type": "application/json", ...(mutating ? SAME_ORIGIN : {}), ...headers },
    data: endpoint.body !== undefined && mutating && endpoint.method !== "DELETE" ? endpoint.body : undefined,
  });
  const body = await response.json().catch(() => null);
  return { status: response.status(), cacheControl: response.headers()["cache-control"] ?? null, code: body?.data?.code ?? null };
}
async function callAll(request: APIRequestContext): Promise<Record<string, Call>> {
  const result: Record<string, Call> = {};
  for (const endpoint of endpoints(ownId)) result[endpoint.name] = await send(request, endpoint);
  return result;
}
const expectNoStore = (calls: Record<string, Call>) => expect(Object.entries(calls).filter(([, call]) => call.cacheControl !== "private, no-store").map(([name, call]) => `${name}: ${call.cacheControl}`)).toEqual([]);
const refused = (calls: Record<string, Call>, status: number, code: string) => Object.entries(calls).filter(([, call]) => call.status !== status || call.code !== code);

test("the matrix lists every handler of the three pages", () => {
  const names = endpoints(ID).map((endpoint) => `${endpoint.method} ${endpoint.url.replace(/\?.*$/, "").replace(ID, "[id]")}`);
  expect(new Set(names).size).toBe(names.length);
  expect(names).toHaveLength(20);
});

test("a guest gets 401 on every endpoint, with a private no-store answer", async ({ request }) => {
  const calls = await callAll(request);
  expect(refused(calls, 401, "unauthenticated")).toEqual([]);
  expectNoStore(calls);
});

test("a signed-in shopper gets 403 on every endpoint", async ({ page }) => {
  await gotoHydrated(page, "/en");
  await signInThroughApi(page, SHOPPER_PHONE);
  const calls = await callAll(page.request);
  expect(refused(calls, 403, "forbidden")).toEqual([]);
  expectNoStore(calls);
});

test("an admin without the keys gets 403 on every endpoint", async ({ page }) => {
  await outsider.signIn(page);
  const calls = await callAll(page.request);
  expect(refused(calls, 403, "forbidden")).toEqual([]);
  expectNoStore(calls);
});

test("an admin holding exactly an endpoint's keys is let past its guard: reads answer 200, the rest their own validation or lookup", async ({ page }) => {
  test.setTimeout(240_000);
  const wrong: string[] = [];
  const all: Record<string, Call> = {};
  for (const [set, account] of holders) {
    await account.signIn(page);
    for (const endpoint of endpoints(ownId).filter((candidate) => candidate.keys.join("+") === set)) {
      const call = await send(page.request, endpoint);
      all[endpoint.name] = call;
      if ([401, 403].includes(call.status) || (endpoint.ok && call.status !== 200)) wrong.push(`${endpoint.name} → ${call.status} ${call.code}`);
    }
  }
  expect(wrong).toEqual([]);
  expectNoStore(all);
});

test("each key of a multi-key endpoint is needed: demotion without either of its two keys, and admin creation without any of its three, is 403", async ({ page }) => {
  const combos: Record<string, string[]> = { noDemote: ["manage-roles", "create-users", "promote-admins"], noRoles: ["demote-admins", "create-users", "promote-admins"], noPromote: ["create-users", "manage-roles"] };
  const accounts = new Map<string, AdminAccount>();
  let index = 0;
  for (const [name, permissions] of Object.entries(combos)) accounts.set(name, await createAdminAccount(`+98912555${String(5200 + index++)}`, { permissions }));
  try {
    const result: Record<string, number[]> = {};
    for (const name of Object.keys(combos)) {
      await accounts.get(name)!.signIn(page);
      await gotoHydrated(page, "/en");
      const demote = await send(page.request, { method: "POST", url: `/api/v1/admin/users/${ID}/demote`, body: { reason: "Guard matrix" } });
      const createAdmin = await send(page.request, { method: "POST", url: "/api/v1/admin/users", body: { phone: "09125559998", roleIds: [ID] } });
      result[name] = [demote.status, createAdmin.status];
    }
    // 403 for the missing key; 400 once past the guards (the role does not exist, so nothing is created).
    expect(result).toEqual({ noDemote: [403, 400], noRoles: [403, 403], noPromote: [403, 403] });
  } finally {
    for (const account of accounts.values()) await account.cleanup();
  }
});

test("every mutation answers a foreign Origin 403 csrf_rejected, even for an admin holding the keys, and a missing Origin the same", async ({ page }) => {
  await manager.signIn(page);
  for (const endpoint of MUTATIONS(ownId)) {
    for (const headers of [{ origin: "https://evil.example" }, { "sec-fetch-site": "cross-site", origin: "https://evil.example" }, {}] as const) {
      const response = await page.request.fetch(`${origin()}${endpoint.url}`, {
        method: endpoint.method,
        headers: { "content-type": "application/json", ...headers },
        data: endpoint.method === "DELETE" ? undefined : endpoint.body,
      });
      const body = await response.json();
      expect([endpoint.name, response.status(), body.data.code]).toEqual([endpoint.name, 403, "csrf_rejected"]);
      expect(response.headers()["cache-control"]).toBe("private, no-store");
    }
  }
  // Nothing was written by the refused requests.
  expect((await pool.query("SELECT count(*)::int AS n FROM users WHERE phone_e164 = '+989125559998'")).rows[0].n).toBe(0);
});

// A same-origin call from the signed-in page, as the app's own requests are.
const call = (page: Page, method: Method, url: string, body?: unknown) =>
  page.evaluate(
    async ([verb, target, payload]) => {
      const response = await fetch(target as string, { method: verb as string, headers: { "content-type": "application/json" }, body: payload ? JSON.stringify(payload) : undefined });
      const json = await response.json().catch(() => null);
      return { status: response.status, code: (json?.data?.code as string | undefined) ?? null };
    },
    [method, url, body] as const,
  );

test("no admin acts on their own account", async ({ page }) => {
  await superAdmin.signIn(page);
  await gotoHydrated(page, "/en");
  const base = `/api/v1/admin/users/${ownId}`;
  expect(await call(page, "POST", `${base}/disable`, { reason: "Guard matrix" })).toEqual({ status: 403, code: "own_account" });
  expect(await call(page, "POST", `${base}/enable`, { reason: "Guard matrix" })).toEqual({ status: 403, code: "own_account" });
  expect(await call(page, "POST", `${base}/demote`, { reason: "Guard matrix" })).toEqual({ status: 403, code: "own_account" });
  expect(await call(page, "PUT", `${base}/roles`, { roleIds: [plainRoleId] })).toEqual({ status: 403, code: "own_account" });
  // Names are the one thing an admin may edit on their own account.
  expect((await call(page, "PATCH", base, { givenName: "Own", familyName: "Name" })).status).toBe(200);
  expect((await pool.query("SELECT status FROM users WHERE id = $1", [ownId])).rows[0].status).toBe("active");
  expect((await pool.query("SELECT count(*)::int AS n FROM user_roles WHERE user_id = $1", [ownId])).rows[0].n).toBeGreaterThan(0);
});

test("a non-super admin cannot disable, enable, demote, re-role or grant super to a super account", async ({ page }) => {
  await manager.signIn(page);
  await gotoHydrated(page, "/en");
  const boss = `/api/v1/admin/users/${ids.boss}`;
  const denied = { status: 403, code: "super_required" };
  expect(await call(page, "POST", `${boss}/disable`, { reason: "Guard matrix" })).toEqual(denied);
  expect(await call(page, "POST", `${boss}/enable`, { reason: "Guard matrix" })).toEqual(denied);
  expect(await call(page, "POST", `${boss}/demote`, { reason: "Guard matrix" })).toEqual(denied);
  expect(await call(page, "PUT", `${boss}/roles`, { roleIds: [plainRoleId] })).toEqual(denied);
  // Granting super is refused too: to a shopper (promotion), to an admin (role edit) and in a new account.
  expect(await call(page, "PUT", `/api/v1/admin/users/${ids.shopper}/roles`, { roleIds: [superRoleId] })).toEqual(denied);
  expect(await call(page, "PUT", `/api/v1/admin/users/${ids.worker}/roles`, { roleIds: [plainRoleId, superRoleId] })).toEqual(denied);
  expect(await call(page, "POST", "/api/v1/admin/users", { phone: "09125559997", roleIds: [superRoleId] })).toEqual(denied);
  expect((await pool.query("SELECT count(*)::int AS n FROM user_roles WHERE user_id = $1 AND role_id = $2", [ids.boss, superRoleId])).rows[0].n).toBe(1);
  expect((await pool.query("SELECT status FROM users WHERE id = $1", [ids.boss])).rows[0].status).toBe("active");
  expect((await pool.query("SELECT count(*)::int AS n FROM users WHERE phone_e164 = '+989125559997'")).rows[0].n).toBe(0);
  // The same non-super admin may manage an ordinary admin.
  expect((await call(page, "PUT", `/api/v1/admin/users/${ids.worker}/roles`, { roleIds: [plainRoleId] })).status).toBe(200);
});

test("nobody can disable or demote the default admin, or remove its super membership", async ({ page }) => {
  await superAdmin.signIn(page);
  await gotoHydrated(page, "/en");
  const base = `/api/v1/admin/users/${defaultAdminId}`;
  const protectedAccount = { status: 409, code: "default_admin_protected" };
  expect(await call(page, "POST", `${base}/disable`, { reason: "Guard matrix" })).toEqual(protectedAccount);
  expect(await call(page, "POST", `${base}/demote`, { reason: "Guard matrix" })).toEqual(protectedAccount);
  expect(await call(page, "PUT", `${base}/roles`, { roleIds: [plainRoleId] })).toEqual(protectedAccount);
  const [row] = (await pool.query("SELECT u.status, (SELECT count(*)::int FROM user_roles ur WHERE ur.user_id = u.id AND ur.role_id = $2) AS super FROM users u WHERE u.id = $1", [defaultAdminId, superRoleId])).rows;
  expect(row).toMatchObject({ status: "active", super: 1 });
  expect(ownDefaultAdmin || row.super === 1).toBe(true);
});

test("the super role cannot be renamed, reduced or deleted through the API, or by raw SQL", async ({ page }) => {
  await superAdmin.signIn(page);
  await gotoHydrated(page, "/en");
  const detail = (await page.evaluate(async (id) => (await fetch(`/api/v1/admin/roles/${id}`)).json(), superRoleId)) as { updatedAt: string; permissions: string[] };
  const protectedRole = { status: 409, code: "super_role_protected" };
  expect(await call(page, "PUT", `/api/v1/admin/roles/${superRoleId}`, { name: "Renamed", permissions: detail.permissions, expectedUpdatedAt: detail.updatedAt })).toEqual(protectedRole);
  expect(await call(page, "PUT", `/api/v1/admin/roles/${superRoleId}`, { name: "super", permissions: ["view-users"], expectedUpdatedAt: detail.updatedAt })).toEqual(protectedRole);
  expect(await call(page, "DELETE", `/api/v1/admin/roles/${superRoleId}?expectedUpdatedAt=${encodeURIComponent(detail.updatedAt)}`)).toEqual(protectedRole);
  // Raw SQL meets the database trigger.
  await expect(pool.query("UPDATE roles SET name = 'hacked' WHERE id = $1", [superRoleId])).rejects.toThrow();
  await expect(pool.query("DELETE FROM roles WHERE id = $1", [superRoleId])).rejects.toThrow();
  await expect(pool.query("DELETE FROM role_permissions WHERE role_id = $1 AND permission_key = 'view-users'", [superRoleId])).rejects.toThrow();
  expect((await pool.query("SELECT name FROM roles WHERE id = $1", [superRoleId])).rows[0].name).toBe("super");
});

test("the pages answer the admin 404 without their permission and open with it", async ({ page }) => {
  const paths = ["/en/admin/discounts", "/en/admin/roles", "/en/admin/roles/new", `/en/admin/roles/${superRoleId}`, "/en/admin/users", `/en/admin/users/${ownId}`, "/admin/discounts", "/admin/roles", "/admin/users"];
  await outsider.signIn(page);
  for (const path of paths) expect((await page.goto(path))?.status(), path).toBe(404);
  await superAdmin.signIn(page);
  for (const path of paths) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    expect(response?.headers()["cache-control"], path).toBe("private, no-store");
  }
  // Each page needs its own key: view-users opens the Users pages and nothing of the others.
  await holders.get("view-users")!.signIn(page);
  expect((await page.goto("/en/admin/users"))?.status()).toBe(200);
  for (const path of ["/en/admin/discounts", "/en/admin/roles"]) expect((await page.goto(path))?.status(), path).toBe(404);
});
