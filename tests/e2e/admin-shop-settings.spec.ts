import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { APIRequestContext, Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { removeTestAccount, signInThroughApi } from "./support/profile-session";
import { expect, test } from "./support/test";

// The Shop settings page through the real server (admin-shop-settings spec, matrix S1-S9): the guard
// matrix of its five endpoints (S1, S8), the three cards end to end (clearing S2, revision S3, stale save S4,
// tracking S5, audit S6), the checkout-closed alert on Shop settings and Orders (S7), a read-only viewer (S1),
// and axe in both locales, both colour schemes and two screen sizes (S9). The settings are one shared row, so each test starts
// from a known empty row and the run restores the original afterwards. Colour contrast is left out of the
// scans like the other admin specs: the admin surface keeps the stock shadcn tokens (breadcrumb, muted text).
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial", timeout: 90_000 });

const SHOPPER_PHONE = "+989125550391";
let full: AdminAccount;
let viewer: AdminAccount;
let ordersOnly: AdminAccount;
let outsider: AdminAccount;
const holders = new Map<string, AdminAccount>();
let pool: pg.Pool;
let original: Record<string, unknown> | undefined;

const SAME_ORIGIN = { "sec-fetch-site": "same-origin" };
const origin = () => new URL(process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000").origin;
const STALE = "2020-01-01T00:00:00.000Z";
interface Endpoint {
  name: string;
  method: "GET" | "PUT";
  url: string;
  body?: unknown;
  /** Every key that lets a caller past the guard; the first is the one the handler names. */
  keys: string[];
  ok?: true;
}
const BASE = "/api/v1/admin/shop-settings";
// A write is sent an invalid body, so a key-holder is refused by validation and nothing changes.
const endpoints: Endpoint[] = [
  { name: "settings", method: "GET", url: BASE, keys: ["view-shop-settings"], ok: true },
  { name: "delivery", method: "PUT", url: `${BASE}/delivery`, body: {}, keys: ["manage-delivery-settings"] },
  { name: "tracking", method: "PUT", url: `${BASE}/tracking`, body: {}, keys: ["manage-delivery-settings"] },
  { name: "gift wrap", method: "PUT", url: `${BASE}/gift-wrap`, body: {}, keys: ["manage-gift-wrap-settings"] },
];

async function send(request: APIRequestContext, endpoint: Pick<Endpoint, "method" | "url" | "body">, headers: Record<string, string> = {}) {
  const mutating = endpoint.method !== "GET";
  const response = await request.fetch(`${origin()}${endpoint.url}`, {
    method: endpoint.method,
    headers: { "content-type": "application/json", ...(mutating ? SAME_ORIGIN : {}), ...headers },
    data: mutating ? endpoint.body : undefined,
  });
  const body = await response.json().catch(() => null);
  return { status: response.status(), cacheControl: response.headers()["cache-control"] ?? null, code: (body?.data?.code ?? null) as string | null };
}

const resetSettings = () =>
  pool.query(
    "UPDATE shop_settings SET delivery_fee_toman = NULL, free_delivery_threshold_toman = NULL, gift_wrap_fee_toman = NULL, tracking_url_prefix = NULL, updated_by = NULL, updated_at = now() WHERE id = 1",
  );

test.beforeAll(async () => {
  full = await createAdminAccount("+989125550392", { permissions: ["view-shop-settings", "manage-delivery-settings", "manage-gift-wrap-settings", "view-orders"] });
  viewer = await createAdminAccount("+989125550393", { permissions: ["view-shop-settings"] });
  ordersOnly = await createAdminAccount("+989125550394", { permissions: ["view-orders"] });
  outsider = await createAdminAccount("+989125550395", { permissions: ["view-products"] });
  for (const [index, key] of ["manage-delivery-settings", "manage-gift-wrap-settings"].entries()) holders.set(key, await createAdminAccount(`+98912555${5700 + index}`, { permissions: [key] }));
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  original = (await pool.query("SELECT * FROM shop_settings WHERE id = 1")).rows[0];
});
test.afterAll(async () => {
  if (original) {
    await pool.query(
      "UPDATE shop_settings SET delivery_fee_toman = $1, free_delivery_threshold_toman = $2, gift_wrap_fee_toman = $3, tracking_url_prefix = $4, revision = $5, updated_at = $6, updated_by = $7 WHERE id = 1",
      [original.delivery_fee_toman, original.free_delivery_threshold_toman, original.gift_wrap_fee_toman, original.tracking_url_prefix, original.revision, original.updated_at, null],
    );
  }
  await removeTestAccount(SHOPPER_PHONE);
  await pool?.end();
  for (const account of [full, viewer, ordersOnly, outsider, ...holders.values()]) await account?.cleanup();
});
test.beforeEach(() => resetSettings());

const card = (page: Page, id: string) => page.locator(`[data-slot="shop-settings-${id}"]`);
const alertOf = (page: Page) => page.locator('[data-slot="checkout-closed-alert"]');
const open = async (page: Page, path = "/en/admin/shop-settings") => {
  await gotoHydrated(page, path);
  await expect(page.locator("h1")).toBeVisible();
  if (path.endsWith("/shop-settings")) await expect(card(page, "delivery")).toBeVisible();
};

test.describe("guards (S1)", () => {
  test("a guest gets 401, a shopper and an admin without the keys 403, always private no-store", async ({ page, request }) => {
    const guest = await Promise.all(endpoints.map((endpoint) => send(request, endpoint)));
    expect(guest.map((call) => [call.status, call.code])).toEqual(endpoints.map(() => [401, "unauthenticated"]));
    expect((await send(request, { method: "GET", url: `${BASE}/status` })).status).toBe(401);
    await gotoHydrated(page, "/en");
    await signInThroughApi(page, SHOPPER_PHONE);
    const shopper = await Promise.all([...endpoints, { name: "status", method: "GET" as const, url: `${BASE}/status`, keys: [] }].map((endpoint) => send(page.request, endpoint)));
    expect(shopper.map((call) => call.status)).toEqual([403, 403, 403, 403, 403]);
    await outsider.signIn(page);
    const none = await Promise.all([...endpoints, { name: "status", method: "GET" as const, url: `${BASE}/status`, keys: [] }].map((endpoint) => send(page.request, endpoint)));
    expect(none.map((call) => call.status)).toEqual([403, 403, 403, 403, 403]);
    expect([...guest, ...shopper, ...none].filter((call) => call.cacheControl !== "private, no-store")).toEqual([]);
  });

  test("a viewer reads but every write is 403; each manage key opens only its own writes, and writes without the view key still reach their own validation", async ({ page }) => {
    await viewer.signIn(page);
    await gotoHydrated(page, "/en");
    expect(await Promise.all(endpoints.map((endpoint) => send(page.request, endpoint).then((call) => call.status)))).toEqual([200, 403, 403, 403]);

    for (const [key, account] of holders) {
      await account.signIn(page);
      await gotoHydrated(page, "/en");
      const calls = Object.fromEntries(await Promise.all(endpoints.map(async (endpoint) => [endpoint.name, (await send(page.request, endpoint)).status] as const)));
      const allowed = (endpoint: Endpoint) => endpoint.keys.includes(key);
      for (const endpoint of endpoints) {
        if (allowed(endpoint)) expect(calls[endpoint.name], `${key} → ${endpoint.name}`).toBe(400);
        else expect(calls[endpoint.name], `${key} → ${endpoint.name}`).toBe(403);
      }
    }
  });

  test("the status endpoint answers view-orders and view-shop-settings holders, and only says whether delivery is configured (S8)", async ({ page }) => {
    for (const account of [ordersOnly, viewer]) {
      await account.signIn(page);
      await gotoHydrated(page, "/en");
      const response = await page.request.get(`${origin()}${BASE}/status`);
      expect(response.status()).toBe(200);
      expect(await response.json()).toEqual({ deliveryConfigured: false });
    }
  });

  test("a write with a foreign origin is refused and a stale write names the current values", async ({ page }) => {
    await full.signIn(page);
    await gotoHydrated(page, "/en");
    const foreign = await page.request.fetch(`${origin()}${BASE}/delivery`, {
      method: "PUT",
      headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" },
      data: { deliveryFeeToman: 1, freeDeliveryThresholdToman: 2, expectedUpdatedAt: STALE },
    });
    expect(foreign.status()).toBe(403);
    const stale = await page.request.fetch(`${origin()}${BASE}/delivery`, {
      method: "PUT",
      headers: { "content-type": "application/json", ...SAME_ORIGIN },
      data: { deliveryFeeToman: 1, freeDeliveryThresholdToman: 2, expectedUpdatedAt: STALE },
    });
    expect(stale.status()).toBe(409);
    const body = await stale.json();
    expect(body.data).toMatchObject({ code: "stale_settings", current: { deliveryFeeToman: null, deliveryConfigured: false } });
  });
});

test.describe("the page", () => {
  test("shows the closed-checkout alert on Shop settings and Orders, and clears both once delivery is saved (S7)", async ({ page }) => {
    await full.signIn(page);
    await open(page, "/en/admin/orders");
    await expect(alertOf(page)).toContainText("Checkout is closed until the delivery fee and free-delivery threshold are set");
    await expect(alertOf(page).getByRole("link", { name: "Open Shop settings" })).toHaveAttribute("href", "/en/admin/shop-settings");
    await alertOf(page).getByRole("link").click();
    await expect(page).toHaveURL(/\/en\/admin\/shop-settings$/);
    await expect(alertOf(page)).toBeVisible();
    await expect(card(page, "delivery").locator('[data-slot="status-badge"]')).toHaveText("Not configured: checkout is closed");

    await page.locator("#shop-settings-fee").fill("50000");
    await page.locator("#shop-settings-threshold").fill("2000000");
    await card(page, "delivery").getByRole("button", { name: "Save" }).click();
    await expect(card(page, "delivery").locator('[data-slot="status-badge"]')).toHaveText("Configured");
    await expect(alertOf(page)).toHaveCount(0);
    await expect(page.locator("#shop-settings-fee")).toHaveValue("50,000");
    await expect(page.locator('[data-slot="last-changed"]')).toHaveCount(1);
    await expect(page.locator('[data-slot="last-changed"]')).toContainText("Last changed by");
    await expect(page.locator('[data-slot^="shop-settings-"] [data-slot="last-changed"]')).toHaveCount(0);

    await gotoHydrated(page, "/en/admin/orders");
    await expect(page.locator("h1")).toBeVisible();
    await expect(alertOf(page)).toHaveCount(0);
    const row = (await pool.query("SELECT delivery_fee_toman::int AS delivery_fee_toman, free_delivery_threshold_toman::int AS free_delivery_threshold_toman FROM shop_settings WHERE id = 1")).rows[0];
    expect(row).toMatchObject({ delivery_fee_toman: 50000, free_delivery_threshold_toman: 2000000 });
    const audit = await pool.query("SELECT action FROM admin_audit_events WHERE action = 'shop_settings.update_delivery' ORDER BY created_at DESC LIMIT 1");
    expect(audit.rows[0]?.action).toBe("shop_settings.update_delivery");
  });

  test("an Orders-only admin sees the warning without a link (S7)", async ({ page }) => {
    await ordersOnly.signIn(page);
    await open(page, "/en/admin/orders");
    await expect(alertOf(page)).toBeVisible();
    await expect(alertOf(page).getByRole("link")).toHaveCount(0);
  });

  test("turns gift wrap on, then off only after the confirm (S2)", async ({ page }) => {
    await full.signIn(page);
    await open(page);
    await page.locator("#shop-settings-gift-wrap-fee").fill("30000");
    await card(page, "gift-wrap").getByRole("button", { name: "Save" }).click();
    await expect(card(page, "gift-wrap").locator('[data-slot="status-badge"]')).toHaveText("On");
    await page.locator("#shop-settings-gift-wrap-fee").fill("");
    await card(page, "gift-wrap").getByRole("button", { name: "Save" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Turn gift wrap off?");
    await dialog.getByRole("button", { name: "Keep gift wrap on" }).click();
    await expect(card(page, "gift-wrap").locator('[data-slot="status-badge"]')).toHaveText("On");
    await card(page, "gift-wrap").getByRole("button", { name: "Save" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Turn off" }).click();
    await expect(card(page, "gift-wrap").locator('[data-slot="status-badge"]')).toHaveText("Off");
    expect((await pool.query("SELECT gift_wrap_fee_toman FROM shop_settings WHERE id = 1")).rows[0]!.gift_wrap_fee_toman).toBeNull();
  });

  test("previews and saves the tracking prefix, rejects a bad one, and clears it freely (S2, S5)", async ({ page }) => {
    await full.signIn(page);
    await open(page);
    await page.locator("#shop-settings-tracking-prefix").fill("ftp://x");
    await card(page, "tracking").getByRole("button", { name: "Save" }).click();
    await expect(page.locator("#shop-settings-tracking-error")).toContainText("http:// or https://");
    await page.locator("#shop-settings-tracking-prefix").fill("https://tracking.post.ir/q=");
    await expect(card(page, "tracking").locator('[data-slot="tracking-preview"] code')).toHaveText("https://tracking.post.ir/q=ABC123");
    await card(page, "tracking").getByRole("button", { name: "Save" }).click();
    await expect(card(page, "tracking").locator('[data-slot="status-badge"]')).toHaveText("Configured");
    await page.locator("#shop-settings-tracking-prefix").fill("");
    await card(page, "tracking").getByRole("button", { name: "Save" }).click();
    await expect(card(page, "tracking").locator('[data-slot="status-badge"]')).toHaveText("Not configured: codes show without a link");
  });

  test("a save after someone else changed the settings shows the notice and the current values, writing nothing (S4)", async ({ page }) => {
    await full.signIn(page);
    await open(page);
    await page.locator("#shop-settings-fee").fill("10000");
    await page.locator("#shop-settings-threshold").fill("500000");
    await pool.query("UPDATE shop_settings SET delivery_fee_toman = 70000, free_delivery_threshold_toman = 3000000, updated_at = now() + interval '1 minute' WHERE id = 1");
    await card(page, "delivery").getByRole("button", { name: "Save" }).click();
    await expect(card(page, "delivery").locator('[data-slot="stale-notice"]')).toContainText("Someone else changed these settings");
    await expect(page.locator("#shop-settings-fee")).toHaveValue("70,000");
    await expect(page.locator("#shop-settings-threshold")).toHaveValue("3,000,000");
    expect((await pool.query("SELECT delivery_fee_toman::int AS delivery_fee_toman FROM shop_settings WHERE id = 1")).rows[0]!.delivery_fee_toman).toBe(70000);
  });

  test("a save on one card resets the others: silently when untouched, with the stale notice when holding edits (S4)", async ({ page }) => {
    await pool.query("UPDATE shop_settings SET gift_wrap_fee_toman = 30000 WHERE id = 1");
    await full.signIn(page);
    await open(page);
    await page.locator("#shop-settings-gift-wrap-fee").fill("45000");
    await page.locator("#shop-settings-fee").fill("50000");
    await page.locator("#shop-settings-threshold").fill("2000000");
    await card(page, "delivery").getByRole("button", { name: "Save" }).click();
    await expect(card(page, "delivery").locator('[data-slot="status-badge"]')).toHaveText("Configured");
    await expect(card(page, "gift-wrap").locator('[data-slot="stale-notice"]')).toContainText("Someone else changed these settings");
    await expect(page.locator("#shop-settings-gift-wrap-fee")).toHaveValue("30,000");
    await expect(card(page, "tracking").locator('[data-slot="stale-notice"]')).toHaveCount(0);
  });

  test("unconfigured amount fields show no 0 placeholder (S2)", async ({ page }) => {
    await full.signIn(page);
    await open(page);
    for (const id of ["#shop-settings-fee", "#shop-settings-threshold", "#shop-settings-gift-wrap-fee"]) {
      await expect(page.locator(id)).toHaveValue("");
      await expect(page.locator(id)).not.toHaveAttribute("placeholder", /./);
    }
  });

  test("the revision rises only when an amount really changes (S3)", async ({ page }) => {
    const revision = async () => Number((await pool.query("SELECT revision FROM shop_settings WHERE id = 1")).rows[0]!.revision);
    await full.signIn(page);
    await open(page);
    const start = await revision();
    await page.locator("#shop-settings-fee").fill("50000");
    await page.locator("#shop-settings-threshold").fill("2000000");
    await card(page, "delivery").getByRole("button", { name: "Save" }).click();
    await expect(card(page, "delivery").locator('[data-slot="status-badge"]')).toHaveText("Configured");
    expect(await revision()).toBe(start + 1);
    await page.locator("#shop-settings-tracking-prefix").fill("https://tracking.post.ir/q=");
    await card(page, "tracking").getByRole("button", { name: "Save" }).click();
    await expect(card(page, "tracking").locator('[data-slot="status-badge"]')).toHaveText("Configured");
    expect(await revision()).toBe(start + 1);
  });

  test("each save audits its changed fields, and a save that changes nothing writes no entry (S6)", async ({ page }) => {
    const entries = async () => (await pool.query("SELECT action FROM admin_audit_events WHERE action LIKE 'shop_settings.%' AND created_at > $1 ORDER BY created_at", [since])).rows.map((row) => row.action);
    const since = new Date();
    await full.signIn(page);
    await open(page);
    await page.locator("#shop-settings-gift-wrap-fee").fill("30000");
    await card(page, "gift-wrap").getByRole("button", { name: "Save" }).click();
    await expect(card(page, "gift-wrap").locator('[data-slot="status-badge"]')).toHaveText("On");
    expect(await entries()).toEqual(["shop_settings.update_gift_wrap"]);
    const noop = await page.request.fetch(`${origin()}${BASE}/gift-wrap`, {
      method: "PUT",
      headers: { "content-type": "application/json", ...SAME_ORIGIN },
      data: { giftWrapFeeToman: 30000, expectedUpdatedAt: (await (await page.request.get(`${origin()}${BASE}`)).json()).updatedAt },
    });
    expect(noop.status()).toBe(200);
    expect(await entries()).toEqual(["shop_settings.update_gift_wrap"]);
  });

  test("a viewer sees the settings read-only (S1)", async ({ page }) => {
    await pool.query("UPDATE shop_settings SET delivery_fee_toman = 1000, free_delivery_threshold_toman = 5000 WHERE id = 1");
    await viewer.signIn(page);
    await open(page);
    for (const id of ["delivery", "gift-wrap", "tracking"]) {
      await expect(card(page, id).getByRole("button", { name: "Save" })).toHaveCount(0);
      await expect(card(page, id).locator("input").first()).toBeDisabled();
    }
  });

  test("an admin without view-shop-settings gets the admin 404 for the page", async ({ page }) => {
    await ordersOnly.signIn(page);
    const response = await page.goto("/en/admin/shop-settings");
    expect(response?.status()).toBe(404);
  });
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: Shop settings and the Orders alert pass axe (S9)`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await full.signIn(page);
        const prefix = locale === "en" ? "/en" : "";
        const scan = async (name: string) => {
          await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
          const results = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
          expect(results.violations.map((v) => `${name} — ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
        };
        await open(page, `${prefix}/admin/shop-settings`);
        await expect(alertOf(page)).toBeVisible();
        await scan("closed checkout");
        await page.locator("#shop-settings-fee").fill("50000");
        await page.locator("#shop-settings-threshold").fill("0");
        await card(page, "delivery").locator('button[type="submit"]').click();
        await expect(page.locator("#shop-settings-threshold-error")).toBeVisible();
        await scan("validation error");
        await pool.query("UPDATE shop_settings SET delivery_fee_toman = 50000, free_delivery_threshold_toman = 2000000, gift_wrap_fee_toman = 30000, tracking_url_prefix = 'https://tracking.post.ir/q=', updated_at = now() WHERE id = 1");
        await open(page, `${prefix}/admin/shop-settings`);
        await expect(alertOf(page)).toHaveCount(0);
        await scan("configured");
        await page.locator("#shop-settings-gift-wrap-fee").fill("");
        await card(page, "gift-wrap").locator('button[type="submit"]').click();
        await expect(page.getByRole("alertdialog")).toBeVisible();
        await scan("gift wrap confirm");
        await pool.query("UPDATE shop_settings SET delivery_fee_toman = NULL, free_delivery_threshold_toman = NULL WHERE id = 1");
        await open(page, `${prefix}/admin/orders`);
        await expect(alertOf(page)).toBeVisible();
        await scan("orders alert");
      });
    }
  }
}
