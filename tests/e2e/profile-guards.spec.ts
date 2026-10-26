import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import dotenv from "dotenv";
import { request as playwrightRequest, type APIRequestContext } from "@playwright/test";
import { expect, test } from "./support/test";
import { removeTestAccount } from "./support/profile-session";

// Profile slice 21: the guards. A guest is sent to sign-in from every profile path, the signed-in
// Orders path is the normal 404, every `/api/v1/me/*` endpoint (found by walking the routes folder, so
// a new one cannot be forgotten) answers a guest 401 with `no-store`, another user's ids answer 404,
// and a cross-origin mutation is refused. Needs the dev server with NUXT_SMS_PROVIDER=mock and the
// mock payment adapter.
dotenv.config({ quiet: true });
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000";
const ORIGIN = new URL(BASE).origin;
const PHONE_A = "+989125550281";
const PHONE_B = "+989125550282";
const MISSING = "0190a000-0000-7000-8000-00000000dead";
const METHODS = ["get", "post", "put", "patch", "delete"] as const;
type Method = (typeof METHODS)[number];

test.describe.configure({ mode: "serial" });
test.beforeEach(async () => {
  await removeTestAccount(PHONE_A);
  await removeTestAccount(PHONE_B);
});
test.afterAll(async () => {
  await removeTestAccount(PHONE_A);
  await removeTestAccount(PHONE_B);
});

/** Every route file under `server/api/v1/me`, as method + path with `[param]` replaced by `id`. */
function meRoutes(): { method: Method; path: string }[] {
  const root = join(process.cwd(), "server/api/v1/me");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else files.push(full);
    }
  };
  walk(root);
  return files.map((file) => {
    const parts = relative(root, file).split(sep);
    const last = parts.pop()!.replace(/\.ts$/, "");
    const dot = last.lastIndexOf(".");
    const name = last.slice(0, dot);
    const method = last.slice(dot + 1) as Method;
    if (!METHODS.includes(method)) throw new Error(`unexpected route file ${file}`);
    const segments = [...parts, ...(name === "index" ? [] : [name])].map((segment) => (segment.startsWith("[") ? MISSING : segment));
    return { method, path: `/api/v1/me/${segments.join("/")}` };
  });
}
const mutating = (method: Method) => method !== "get";

async function newClient(): Promise<APIRequestContext> {
  return playwrightRequest.newContext({ baseURL: ORIGIN, extraHTTPHeaders: { origin: ORIGIN } });
}
async function signedIn(phone: string): Promise<APIRequestContext> {
  const client = await newClient();
  const requested = await client.post("/api/v1/auth/otp/request", { data: { phone, locale: "en" } });
  expect(requested.status()).toBe(200);
  const { testCode } = (await requested.json()) as { testCode?: string };
  expect(testCode, "the dev server must run with NUXT_SMS_PROVIDER=mock").toMatch(/^\d{5}$/);
  expect((await client.post("/api/v1/auth/otp/verify", { data: { phone, code: testCode } })).status()).toBe(200);
  return client;
}
const send = (client: APIRequestContext, method: Method, path: string, headers: Record<string, string> = {}) =>
  client.fetch(path, { method: method.toUpperCase(), headers: { "content-type": "application/json", ...headers }, ...(mutating(method) ? { data: {} } : {}), maxRedirects: 0 });

test("the route walk finds every profile endpoint", () => {
  const routes = meRoutes().map((route) => `${route.method} ${route.path.replace(MISSING, "{id}")}`).sort();
  expect(routes.length).toBeGreaterThanOrEqual(20);
  for (const expected of ["get /api/v1/me/account", "patch /api/v1/me/account", "get /api/v1/me/wallet", "post /api/v1/me/wallet/topups", "get /api/v1/me/favorites/items", "post /api/v1/me/phone-change/verify"]) {
    expect(routes).toContain(expected);
  }
});

test("a guest is sent to sign-in from every profile path, in both locales, uncached", async () => {
  const guest = await newClient();
  for (const prefix of ["", "/en"]) {
    for (const path of ["/profile", "/profile/addresses", "/profile/wallet", "/profile/favorites", "/profile/orders"]) {
      const response = await guest.get(`${prefix}${path}`, { maxRedirects: 0 });
      expect(response.status(), `${prefix}${path}`).toBe(302);
      const location = response.headers().location ?? "";
      expect(location, `${prefix}${path}`).toMatch(new RegExp(`^${prefix}/sign-in\\?redirect=`));
      expect(decodeURIComponent(location), `${prefix}${path}`).toContain(`${prefix}${path}`);
      expect(response.headers()["cache-control"], `${prefix}${path}`).toContain("no-store");
    }
  }
  await guest.dispose();
});

test("the signed-in Orders paths are the profile page, and a path below an order is the normal 404", async () => {
  const user = await signedIn(PHONE_A);
  for (const path of ["/profile/orders", "/en/profile/orders", "/profile/orders/anything"]) {
    const response = await user.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(200);
    expect(await response.text(), path).toContain('data-page="profile"');
  }
  for (const path of ["/profile/orders/a/b"]) {
    const response = await user.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(404);
    expect(await response.text(), path).not.toContain('data-page="profile"');
  }
  await user.dispose();
});

test("every /me endpoint answers a guest 401, never reads a thing, and is not cached", async () => {
  const guest = await newClient();
  for (const { method, path } of meRoutes()) {
    const response = await send(guest, method, path);
    const label = `${method} ${path.replace(MISSING, "{id}")}`;
    expect(response.status(), label).toBe(401);
    expect(response.headers()["cache-control"], label).toContain("no-store");
    expect((await response.json()).data?.code, label).toBe("unauthenticated");
  }
  await guest.dispose();
});

test("another user's ids answer 404 with no-store and change nothing", async () => {
  const owner = await signedIn(PHONE_A);
  const other = await signedIn(PHONE_B);
  const address = (await (await owner.post("/api/v1/me/addresses", { data: { label: null, province: "Tehran", city: "Tehran", postalCode: "1000000001", addressText: "Street 1", recipientPhone: "09121112233" } })).json()) as { id: string };
  const topup = (await (await owner.post("/api/v1/me/wallet/topups", { data: { amountToman: 5_000, locale: "en" } })).json()) as { id: string };
  expect(address.id).toBeTruthy();
  expect(topup.id).toBeTruthy();

  const attempts: Array<[Method, string, unknown?]> = [
    ["patch", `/api/v1/me/addresses/${address.id}`, { city: "Hijacked" }],
    ["delete", `/api/v1/me/addresses/${address.id}`],
    ["put", `/api/v1/me/addresses/${address.id}/default`],
    ["get", `/api/v1/me/wallet/topups/${topup.id}`],
    ["post", `/api/v1/me/wallet/topups/${topup.id}/redirect`],
    // The same ids that do not exist at all answer the same way, so a stranger learns nothing.
    ["patch", `/api/v1/me/addresses/${MISSING}`, { city: "Nowhere" }],
    ["get", `/api/v1/me/wallet/topups/${MISSING}`],
    ["post", `/api/v1/me/wallet/topups/${MISSING}/redirect`],
  ];
  for (const [method, path, data] of attempts) {
    const response = await other.fetch(path, { method: method.toUpperCase(), headers: { "content-type": "application/json" }, ...(data !== undefined ? { data } : mutating(method) ? { data: {} } : {}) });
    expect(response.status(), `${method} ${path}`).toBe(404);
    expect(response.headers()["cache-control"], `${method} ${path}`).toContain("no-store");
  }

  // The owner's data is exactly as it was, and the other user sees none of it.
  const mine = (await (await owner.get("/api/v1/me/addresses")).json()) as { items: Array<{ id: string; city: string }> };
  expect(mine.items).toEqual([expect.objectContaining({ id: address.id, city: "Tehran" })]);
  expect(((await (await other.get("/api/v1/me/addresses")).json()) as { items: unknown[] }).items).toEqual([]);
  const theirWallet = (await (await other.get("/api/v1/me/wallet")).json()) as { pendingTopups: unknown[]; postedBalanceToman: number };
  expect(theirWallet.pendingTopups).toEqual([]);
  expect(theirWallet.postedBalanceToman).toBe(0);
  const ownWallet = (await (await owner.get("/api/v1/me/wallet")).json()) as { pendingTopups: Array<{ id: string }> };
  expect(ownWallet.pendingTopups.map((row) => row.id)).toEqual([topup.id]);
  await owner.dispose();
  await other.dispose();
});

test("a cross-origin mutation is refused on every mutating /me endpoint, and a cross-site fetch too", async () => {
  const user = await signedIn(PHONE_A);
  const routes = meRoutes().filter((route) => mutating(route.method));
  expect(routes.length).toBeGreaterThanOrEqual(10);
  for (const { method, path } of routes) {
    const label = `${method} ${path.replace(MISSING, "{id}")}`;
    for (const headers of [{ origin: "https://evil.example" }, { "sec-fetch-site": "cross-site" }]) {
      const response = await send(user, method, path, headers);
      expect(response.status(), `${label} ${JSON.stringify(headers)}`).toBe(403);
      expect((await response.json()).data?.code, label).toBe("csrf_rejected");
    }
  }
  // Nothing was changed by any of them.
  expect(((await (await user.get("/api/v1/me/addresses")).json()) as { items: unknown[] }).items).toEqual([]);
  await user.dispose();
});

test("reads are private and uncached for a signed-in user too", async () => {
  const user = await signedIn(PHONE_A);
  for (const { method, path } of meRoutes().filter((route) => route.method === "get" && !route.path.includes(MISSING))) {
    const response = await send(user, method, path);
    expect(response.status(), path).toBeLessThan(500);
    expect(response.headers()["cache-control"], path).toContain("no-store");
  }
  await user.dispose();
});
