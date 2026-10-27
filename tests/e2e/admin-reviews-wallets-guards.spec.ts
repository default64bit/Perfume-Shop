import dotenv from "dotenv";
import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { removeTestAccount } from "./support/profile-session";
import { expect, test } from "./support/test";

// The guard matrix of the admin Reviews and Wallets effort (plan "Test plan"), through the real
// server: every new endpoint answers a guest 401, a signed-in shopper 403 and an admin without the
// key 403; an admin with the key is let past the guard; every mutation answers a foreign Origin 403
// `csrf_rejected`; and every answer, refusals included, is `private, no-store`. The pages answer the
// admin 404 without their permission. (The one-key-alone cases of the two-key endpoints are in
// admin-guard-matrix.spec.ts.)
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const SHOPPER_PHONE = "+989125550311";
const ADJUSTMENT = { direction: "credit", amountToman: 1000, reason: "Guard matrix", requestId: ID };

interface Endpoint {
  name: string;
  method: "GET" | "POST";
  url: string;
  body?: unknown;
  /** What an admin holding the key gets: 200 for the reads that exist, otherwise the lookup's own answer (past the guard). */
  withKey: number;
}
// Filled in once the super admin's own user id (a user that surely exists) is known.
const endpoints = (ownId: string): Endpoint[] => [
  { name: "reviews list", method: "GET", url: "/api/v1/admin/reviews", withKey: 200 },
  { name: "one review", method: "GET", url: `/api/v1/admin/reviews/${ID}`, withKey: 404 },
  { name: "verify", method: "POST", url: `/api/v1/admin/reviews/${ID}/verify`, body: {}, withKey: 404 },
  { name: "reject", method: "POST", url: `/api/v1/admin/reviews/${ID}/reject`, body: { reason: "Guard matrix" }, withKey: 404 },
  { name: "hide", method: "POST", url: `/api/v1/admin/reviews/${ID}/hide`, body: { reason: "Guard matrix" }, withKey: 404 },
  { name: "nav counts", method: "GET", url: "/api/v1/admin/nav-counts", withKey: 200 },
  { name: "wallets list", method: "GET", url: "/api/v1/admin/wallets", withKey: 200 },
  { name: "wallet detail", method: "GET", url: `/api/v1/admin/wallets/${ownId}`, withKey: 200 },
  { name: "wallet transactions", method: "GET", url: `/api/v1/admin/wallets/${ownId}/transactions`, withKey: 200 },
  { name: "adjustment", method: "POST", url: `/api/v1/admin/wallets/${ownId}/adjustments`, body: ADJUSTMENT, withKey: 403 }, // own wallet: past the guard, refused by the rule
];
const MUTATIONS = (ownId: string) => endpoints(ownId).filter((endpoint) => endpoint.method === "POST");

let superAdmin: AdminAccount;
let outsider: AdminAccount;
let pool: pg.Pool;
let ownId = "";

test.beforeAll(async () => {
  superAdmin = await createAdminAccount("+989125550312");
  outsider = await createAdminAccount("+989125550313", { permissions: ["view-orders"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  ownId = String((await pool.query("SELECT id FROM users WHERE phone_e164 = '+989125550312'")).rows[0].id);
});
test.afterAll(async () => {
  await removeTestAccount(SHOPPER_PHONE);
  await pool?.end();
  await superAdmin?.cleanup();
  await outsider?.cleanup();
});

// A browser marks its own calls `Sec-Fetch-Site: same-origin` (the guard's first check; the configured site URL may differ from the test server's).
const SAME_ORIGIN = { "sec-fetch-site": "same-origin" };
const origin = () => new URL(process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000").origin;
type Call = { status: number; cacheControl: string | null; code: string | null };

async function callAll(request: import("@playwright/test").APIRequestContext, extraHeaders: Record<string, string> = {}): Promise<Record<string, Call>> {
  const result: Record<string, Call> = {};
  for (const endpoint of endpoints(ownId)) {
    const headers = { "content-type": "application/json", ...(endpoint.method === "POST" ? SAME_ORIGIN : {}), ...extraHeaders };
    const response = await request.fetch(`${origin()}${endpoint.url}`, { method: endpoint.method, headers, data: endpoint.method === "POST" ? endpoint.body : undefined });
    const body = await response.json().catch(() => null);
    result[endpoint.name] = { status: response.status(), cacheControl: response.headers()["cache-control"] ?? null, code: body?.data?.code ?? null };
  }
  return result;
}
const expectNoStore = (calls: Record<string, Call>) => expect(Object.entries(calls).filter(([, call]) => call.cacheControl !== "private, no-store").map(([name, call]) => `${name}: ${call.cacheControl}`)).toEqual([]);

test("a guest gets 401 on every endpoint, with a private no-store answer", async ({ request }) => {
  const calls = await callAll(request);
  expect(Object.entries(calls).filter(([, call]) => call.status !== 401 || call.code !== "unauthenticated")).toEqual([]);
  expectNoStore(calls);
});

test("a signed-in shopper gets 403 on every endpoint", async ({ page }) => {
  // Signed in through the page's own same-origin calls, as a shopper (no role).
  await gotoHydrated(page, "/en");
  await page.evaluate(async (phone) => {
    const post = (url: string, body: unknown) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const requested = await (await post("/api/v1/auth/otp/request", { phone, locale: "en" })).json();
    const verified = await post("/api/v1/auth/otp/verify", { phone, code: requested.testCode });
    if (!verified.ok) throw new Error(`sign-in failed: ${verified.status}`);
  }, SHOPPER_PHONE);
  const calls = await callAll(page.request);
  expect(Object.entries(calls).filter(([, call]) => call.status !== 403 || call.code !== "forbidden")).toEqual([]);
  expectNoStore(calls);
});

test("an admin without the key gets 403 on every endpoint", async ({ page }) => {
  await outsider.signIn(page);
  const calls = await callAll(page.request);
  // Any admin may read the bell and queue counts (they only carry the queues the admin's permissions allow).
  expect(calls["nav counts"]?.status).toBe(200);
  expect(Object.entries(calls).filter(([name, call]) => name !== "nav counts" && (call.status !== 403 || call.code !== "forbidden"))).toEqual([]);
  expectNoStore(calls);
});

test("an admin with the keys is let past every guard: the reads answer 200, a lookup its own answer", async ({ page }) => {
  await superAdmin.signIn(page);
  const calls = await callAll(page.request);
  expect(Object.fromEntries(endpoints(ownId).map((endpoint) => [endpoint.name, calls[endpoint.name]!.status]))).toEqual(Object.fromEntries(endpoints(ownId).map((endpoint) => [endpoint.name, endpoint.withKey])));
  expect(calls.adjustment!.code).toBe("own_wallet");
  expectNoStore(calls);
});

test("every mutation answers a foreign Origin 403 csrf_rejected, even for an admin holding the key, and a missing Origin the same", async ({ page }) => {
  await superAdmin.signIn(page);
  for (const endpoint of MUTATIONS(ownId)) {
    for (const headers of [{ origin: "https://evil.example" }, { "sec-fetch-site": "cross-site", origin: "https://evil.example" }, {}] as const) {
      const response = await page.request.fetch(`${origin()}${endpoint.url}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, data: endpoint.body });
      const body = await response.json();
      expect([endpoint.name, response.status(), body.data.code]).toEqual([endpoint.name, 403, "csrf_rejected"]);
      expect(response.headers()["cache-control"]).toBe("private, no-store");
    }
  }
  // Nothing was changed by the refused requests.
  expect((await pool.query("SELECT count(*)::int AS n FROM wallet_ledger_entries WHERE reason = 'Guard matrix'")).rows[0].n).toBe(0);
});

test("the pages answer the admin 404 without their permission and open with it", async ({ page }) => {
  await outsider.signIn(page);
  for (const path of ["/en/admin/reviews", "/en/admin/wallets", `/en/admin/wallets/${ownId}`, "/admin/reviews", "/admin/wallets"]) {
    expect((await page.goto(path))?.status(), path).toBe(404);
  }
  await superAdmin.signIn(page);
  for (const path of ["/en/admin/reviews", "/en/admin/wallets", `/en/admin/wallets/${ownId}`]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    expect(response?.headers()["cache-control"], path).toBe("private, no-store");
  }
});
