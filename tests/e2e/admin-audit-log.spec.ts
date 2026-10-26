import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The Audit log feed through the real server (admin-audit-log spec): the guard of the list read, the page
// 404 without the permission, events under Tehran day headings with the outcome badge and an unknown key
// shown raw, a read that writes no audit row, and axe in both locales. Rows are inserted directly (the
// table is append-only, so they stay and are inserted once; each carries a unique action marker the assertions look for).
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial", timeout: 90_000 });

let holder: AdminAccount;
let outsider: AdminAccount;
let linker: AdminAccount;
let holderId: string;
let pool: pg.Pool;
const origin = () => new URL(process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000").origin;
const URL_PATH = "/api/v1/admin/audit-log";
const UNKNOWN = "e2e.unknown_key";

test.beforeAll(async () => {
  holder = await createAdminAccount("+989125550411", { permissions: ["view-audit-log"] });
  outsider = await createAdminAccount("+989125550412", { permissions: ["view-orders"] });
  linker = await createAdminAccount("+989125550413", { permissions: ["view-audit-log", "view-users"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  holderId = (await pool.query("SELECT id FROM users WHERE phone_e164 = '+989125550411'")).rows[0].id;
  // Events for the Open link (the holder's own, existing account) and for a record that no longer exists, and a 14-entry price change.
  const GHOST_USER = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61";
  await pool.query(
    "INSERT INTO admin_audit_events (actor_user_id, action, entity_type, entity_id, outcome, change_summary, created_at) SELECT NULL, 'user.promote', 'user', $1, 'success', '{}', '2099-10-24T20:36:00Z' WHERE NOT EXISTS (SELECT 1 FROM admin_audit_events WHERE action = 'user.promote' AND entity_id = $1)",
    [holderId],
  );
  await pool.query(
    "INSERT INTO admin_audit_events (actor_user_id, action, entity_type, entity_id, outcome, change_summary, created_at) SELECT NULL, 'user.disable', 'user', $1, 'success', '{}', '2099-10-24T20:35:00Z' WHERE NOT EXISTS (SELECT 1 FROM admin_audit_events WHERE action = 'user.disable' AND entity_id = $1)",
    [GHOST_USER],
  );
  const prices = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`perfume-${i}`, { from: 1000 + i, to: 2000 + i }]));
  await pool.query(
    "INSERT INTO admin_audit_events (actor_user_id, action, entity_type, entity_id, outcome, change_summary, created_at) SELECT NULL, 'bottle-size.prices', 'bottle_size', NULL, 'success', $1, '2099-10-24T20:55:00Z' WHERE NOT EXISTS (SELECT 1 FROM admin_audit_events WHERE action = 'bottle-size.prices' AND created_at = '2099-10-24T20:55:00Z')",
    [JSON.stringify({ prices })],
  );
  // Two instants that share a UTC date but fall on adjacent Tehran days, far in the future so they head the feed.
  const seeded = Number((await pool.query("SELECT count(*)::int AS n FROM admin_audit_events WHERE action = 'e2e.page'")).rows[0].n) > 0;
  // A failed event, as the unreadable-destination reveal records it (the page must render the outcome whichever way it arrived).
  await pool.query(
    "INSERT INTO admin_audit_events (actor_user_id, action, entity_type, outcome, change_summary, created_at) SELECT NULL, 'e2e.failed_reveal', 'e2e', 'failed', '{\"reasonCode\":\"unreadable\"}', '2099-10-24T20:30:00Z' WHERE NOT EXISTS (SELECT 1 FROM admin_audit_events WHERE action = 'e2e.failed_reveal')",
  );
  if (!seeded) {
  await pool.query(
    "INSERT INTO admin_audit_events (actor_user_id, action, entity_type, outcome, change_summary, reason, created_at) VALUES (NULL, $1, 'e2e', 'denied', NULL, 'late evening', '2099-10-24T20:20:00Z'), (NULL, 'telegram-binding.stop', 'telegram_binding', 'success', '{}', NULL, '2099-10-24T20:40:00Z')",
    [UNKNOWN],
  );
  // Enough events behind them for a second page.
  await pool.query("INSERT INTO admin_audit_events (actor_user_id, action, entity_type, outcome, change_summary, created_at) SELECT NULL, 'e2e.page', 'e2e', 'success', '{\"a\":{\"from\":1,\"to\":2}}', '2099-10-23T08:00:00Z'::timestamptz + (n || ' seconds')::interval FROM generate_series(1, 22) n");
  }
});
test.afterAll(async () => {
  await pool?.end();
  for (const account of [holder, outsider, linker]) await account?.cleanup();
});

test("the list read answers 401 to a guest, 403 without the key, 200 to a holder, always private no-store", async ({ page, request }) => {
  const guest = await request.get(`${origin()}${URL_PATH}`);
  expect([guest.status(), guest.headers()["cache-control"]]).toEqual([401, "private, no-store"]);
  await outsider.signIn(page);
  await gotoHydrated(page, "/en");
  const refused = await page.request.get(`${origin()}${URL_PATH}`);
  expect([refused.status(), refused.headers()["cache-control"]]).toEqual([403, "private, no-store"]);
  await holder.signIn(page);
  await gotoHydrated(page, "/en");
  const ok = await page.request.get(`${origin()}${URL_PATH}`);
  expect([ok.status(), ok.headers()["cache-control"]]).toEqual([200, "private, no-store"]);
  expect((await ok.json()).items.length).toBeLessThanOrEqual(20);
});

test("the detail read answers 401, 403, 400 for a malformed id, 404 for an unknown one and 200 with the summary, always private no-store", async ({ page, request }) => {
  const id = (await pool.query("SELECT id FROM admin_audit_events WHERE action = 'e2e.page' LIMIT 1")).rows[0].id as string;
  const guest = await request.get(`${origin()}${URL_PATH}/${id}`);
  expect([guest.status(), guest.headers()["cache-control"]]).toEqual([401, "private, no-store"]);
  await outsider.signIn(page);
  await gotoHydrated(page, "/en");
  expect((await page.request.get(`${origin()}${URL_PATH}/${id}`)).status()).toBe(403);
  await holder.signIn(page);
  await gotoHydrated(page, "/en");
  const bad = await page.request.get(`${origin()}${URL_PATH}/not-a-uuid`);
  expect([bad.status(), bad.headers()["cache-control"]]).toEqual([400, "private, no-store"]);
  expect((await page.request.get(`${origin()}${URL_PATH}/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b`)).status()).toBe(404);
  const ok = await page.request.get(`${origin()}${URL_PATH}/${id}`);
  expect([ok.status(), ok.headers()["cache-control"]]).toEqual([200, "private, no-store"]);
  expect(await ok.json()).toMatchObject({ id, action: "e2e.page", summary: { a: { from: 1, to: 2 } } });
});

test("pages with Next and Previous, and a tampered cursor restarts at the newest events and leaves the URL", async ({ page }) => {
  await holder.signIn(page);
  await gotoHydrated(page, "/en/admin/audit-log");
  const cards = page.locator('[data-slot="audit-event"]');
  await expect(cards).toHaveCount(20);
  const firstPage = await cards.evaluateAll((els) => els.map((el) => el.textContent));
  await expect(page.locator('[data-slot="audit-previous"]')).toBeDisabled();
  await page.locator('[data-slot="audit-next"]').click();
  await expect(page).toHaveURL(/cursor=/);
  await expect(page.locator('[data-slot="audit-feed-heading"]')).toBeFocused();
  await expect(page.locator('[data-slot="audit-previous"]')).toBeEnabled();
  await page.locator('[data-slot="audit-previous"]').click();
  await expect(page).not.toHaveURL(/cursor=/);
  expect(await cards.evaluateAll((els) => els.map((el) => el.textContent))).toEqual(firstPage);
  await gotoHydrated(page, "/en/admin/audit-log?cursor=garbage");
  await expect(cards).toHaveCount(20);
  await expect(page).not.toHaveURL(/cursor=/);
});

test("recorded denied and failed events show a red dot and an outcome badge, success events a neutral dot", async ({ page }) => {
  await holder.signIn(page);
  await gotoHydrated(page, "/en/admin/audit-log");
  const cards = page.locator('[data-slot="audit-event"]');
  const denied = cards.filter({ has: page.locator('[data-slot="raw-action"]', { hasText: UNKNOWN }) }).first();
  const failed = cards.filter({ has: page.locator('[data-slot="raw-action"]', { hasText: "e2e.failed_reveal" }) }).first();
  await expect(denied.locator('[data-slot="outcome-badge"]')).toHaveText("Denied");
  await expect(failed.locator('[data-slot="outcome-badge"]')).toHaveText("Failed");
  for (const card of [denied, failed]) await expect(card.locator('[data-slot="audit-dot"]')).toHaveClass(/bg-destructive/);
  const success = cards.filter({ hasText: "Telegram alerts stopped" }).first();
  await expect(success.locator('[data-slot="outcome-badge"]')).toHaveCount(0);
  await expect(success.locator('[data-slot="audit-dot"]')).not.toHaveClass(/bg-destructive/);
});

test("a real refusal recorded by the server shows on the page as a Denied card for its action", async ({ page }) => {
  await outsider.signIn(page);
  await gotoHydrated(page, "/en");
  const refused = await page.request.fetch(`${origin()}/api/v1/admin/brands/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a60`, { method: "DELETE", headers: { "sec-fetch-site": "same-origin", "content-type": "application/json" } });
  expect(refused.status()).toBe(403);
  await holder.signIn(page);
  await gotoHydrated(page, "/en/admin/audit-log?q=0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a60");
  const card = page.locator('[data-slot="audit-event"]').first();
  await expect(card).toContainText("Brand deleted");
  await expect(card.locator('[data-slot="outcome-badge"]')).toHaveText("Denied");
});

test("clicking a card opens its Details panel with one detail request, text inside does not close it, the card header does", async ({ page }) => {
  await holder.signIn(page);
  await gotoHydrated(page, "/en/admin/audit-log");
  const requests: string[] = [];
  page.on("request", (req) => req.url().includes(`${URL_PATH}/`) && !req.url().endsWith("/actors") && requests.push(req.url()));
  const card = page.locator('[data-slot="audit-event"]').filter({ hasText: "e2e.page" }).first();
  await expect(card).toBeVisible();
  const toggle = card.locator('[data-slot="details-toggle"]');
  await card.locator('[data-slot="raw-action"]').click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(card.locator('[data-slot="details-rows"] li')).toHaveText("A: 1 → 2");
  await expect(card.locator('[data-slot="detail-group"]')).toHaveText("Other");
  await card.locator('[data-slot="detail-key"]').click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await card.locator('[data-slot="raw-action"]').click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(requests).toHaveLength(1);
});

test("the actors read answers a holder with the distinct admins, private no-store", async ({ page }) => {
  await holder.signIn(page);
  await gotoHydrated(page, "/en");
  const response = await page.request.get(`${origin()}${URL_PATH}/actors`);
  expect([response.status(), response.headers()["cache-control"]]).toEqual([200, "private, no-store"]);
  const { items } = await response.json();
  expect(new Set(items.map((actor: { id: string }) => actor.id)).size).toBe(items.length);
});

test("filters come from the URL: an unknown key is excluded by a group and included without one, search is exact, Clear filters resets", async ({ page }) => {
  await holder.signIn(page);
  const cards = page.locator('[data-slot="audit-event"]');
  await gotoHydrated(page, "/en/admin/audit-log");
  await expect(cards.filter({ hasText: "e2e.page" }).first()).toBeVisible();
  await gotoHydrated(page, "/en/admin/audit-log?group=people");
  await expect(page.locator('[data-slot="audit-clear"]')).toBeVisible();
  await expect(cards.filter({ hasText: "e2e.page" })).toHaveCount(0);
  await gotoHydrated(page, `/en/admin/audit-log?q=${UNKNOWN}`);
  await expect(page.locator('[data-slot="audit-empty"]')).toContainText("No events match these filters.");
  await page.locator('[data-slot="audit-empty"]').getByRole("button", { name: "Clear filters" }).click();
  await expect(page).not.toHaveURL(/q=/);
  await expect(cards.first()).toBeVisible();
  // Typing is debounced and written to the URL.
  await page.getByRole("searchbox").fill("not-an-id");
  await expect(page).toHaveURL(/q=not-an-id/);
  await expect(page.locator('[data-slot="audit-empty"]')).toContainText("No events match these filters.");
  // An invalid value is dropped and the address cleaned.
  await gotoHydrated(page, "/en/admin/audit-log?group=bogus&from=2026-13-40");
  await expect(cards.first()).toBeVisible();
  await expect(page).not.toHaveURL(/bogus|2026-13-40/);
});

test("the entity chip restricts the feed, shows type/id for a record that cannot be named, and is removed with both parameters", async ({ page }) => {
  await holder.signIn(page);
  const ghost = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5f";
  await gotoHydrated(page, `/en/admin/audit-log?entityType=order&entityId=${ghost}`);
  const chip = page.locator('[data-slot="audit-chip"]');
  await expect(chip).toContainText(`History of order/${ghost}`);
  await expect(chip.locator("code")).toBeVisible();
  await expect(page.locator('[data-slot="audit-empty"]')).toContainText("No events match these filters.");
  await page.locator('[data-slot="audit-chip-remove"]').click();
  await expect(page).not.toHaveURL(/entity/);
  await expect(page.locator('[data-slot="audit-event"]').first()).toBeVisible();
  // Either parameter alone is ignored and cleaned from the address.
  await gotoHydrated(page, "/en/admin/audit-log?entityType=order");
  await expect(page.locator('[data-slot="audit-event"]').first()).toBeVisible();
  await expect(page).not.toHaveURL(/entityType/);
});

test("the toolbar wraps on a 390 px phone with no horizontal scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await holder.signIn(page);
  await gotoHydrated(page, "/admin/audit-log?group=sales&from=2026-10-25");
  await expect(page.locator('[data-slot="audit-filters"]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("an admin without view-audit-log gets the admin 404 for the page", async ({ page }) => {
  await outsider.signIn(page);
  expect((await page.goto("/en/admin/audit-log"))?.status()).toBe(404);
});

test("lists events under Tehran day headings, newest first, with the outcome badge and the raw unknown key; viewing writes nothing", async ({ page }) => {
  const count = async () => Number((await pool.query("SELECT count(*)::int AS n FROM admin_audit_events")).rows[0].n);
  const before = await count();
  await holder.signIn(page);
  await gotoHydrated(page, "/en/admin/audit-log");
  await expect(page.locator('[data-slot="audit-event"]').first()).toBeVisible();
  const headings = await page.locator('[data-slot="audit-day"] h3').allTextContents();
  expect(headings.slice(0, 2)).toEqual(["25 Oct 2099", "24 Oct 2099"]);
  const first = page.locator('[data-slot="audit-day"]').first().locator('[data-slot="audit-event"]').filter({ hasText: "Telegram alerts stopped" }).first();
  await expect(first).toContainText("System");
  await expect(first.locator('[data-slot="time"]')).toHaveText("00:10");
  const unknown = page.locator('[data-slot="audit-event"]', { has: page.locator('[data-slot="raw-action"]', { hasText: UNKNOWN }) }).first();
  await expect(unknown.locator('[data-slot="outcome-badge"]')).toHaveText("Denied");
  await expect(unknown.locator('[data-slot="reason"]')).toHaveText("“late evening”");
  expect(await count()).toBe(before);
});

for (const locale of ["fa", "en"] as const) {
  test(`${locale}: the feed is mirrored and passes axe`, async ({ page }) => {
    await holder.signIn(page);
    await gotoHydrated(page, locale === "en" ? "/en/admin/audit-log" : "/admin/audit-log");
    await expect(page.locator('[data-slot="audit-event"]').first()).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
    const results = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  });
}

// --- the verification pass (admin-audit-log "Verification and acceptance") ------------------------------------------------

const GHOST_USER = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61";
const cardOf = (page: import("@playwright/test").Page, text: string) => page.locator('[data-slot="audit-event"]').filter({ hasText: text }).first();
const noHorizontalScroll = (page: import("@playwright/test").Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const axeClean = async (page: import("@playwright/test").Page, name: string) => {
  const results = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
  expect(results.violations.map((v) => `${name} — ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
};

test("opens and closes a card by keyboard and by click, and Show all reveals the 14 price changes in place", async ({ page }) => {
  await holder.signIn(page);
  await gotoHydrated(page, "/en/admin/audit-log");
  const card = cardOf(page, "Bottle size prices changed");
  const toggle = card.locator('[data-slot="details-toggle"]');
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(card.locator('[data-slot="details-rows"] li')).toHaveCount(5);
  await card.locator('[data-slot="show-all"]').click();
  await expect(card.locator('[data-slot="details-rows"] li')).toHaveCount(14);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.focus();
  await page.keyboard.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(card.locator('[data-slot="details-panel"]')).toHaveAttribute("inert", "");
  await toggle.click();
  await expect(card.locator('[data-slot="details-rows"] li')).toHaveCount(5);
});

test("honours reduced motion: the panel has no transition", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await holder.signIn(page);
  await gotoHydrated(page, "/en/admin/audit-log");
  expect(await cardOf(page, "Bottle size prices changed").locator('[data-slot="details-panel"]').evaluate((el) => getComputedStyle(el).transitionProperty)).toBe("none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await gotoHydrated(page, "/en/admin/audit-log");
  expect(await cardOf(page, "Bottle size prices changed").locator('[data-slot="details-panel"]').evaluate((el) => getComputedStyle(el).transitionDuration)).toBe("0.3s");
});

test("the Open link needs the page's permission and an existing record", async ({ page }) => {
  await holder.signIn(page);
  await gotoHydrated(page, "/en/admin/audit-log");
  const promoted = cardOf(page, "promoted");
  await promoted.locator('[data-slot="details-toggle"]').click();
  await expect(promoted.locator('[data-slot="detail-key"]')).toHaveText("user.promote");
  await expect(promoted.locator('[data-slot="open-link"]')).toHaveCount(0);

  await linker.signIn(page);
  await gotoHydrated(page, "/en/admin/audit-log");
  const withLink = page.locator('[data-slot="audit-event"]').filter({ hasText: "promoted" }).first();
  await withLink.locator('[data-slot="details-toggle"]').click();
  await expect(withLink.locator('[data-slot="open-link"]')).toHaveAttribute("href", `/en/admin/users/${holderId}`);
  const gone = page.locator('[data-slot="audit-event"]').filter({ hasText: "disabled the account of a user" }).first();
  await gone.locator('[data-slot="details-toggle"]').click();
  await expect(gone.locator('[data-slot="detail-key"]')).toHaveText("user.disable");
  await expect(gone.locator('[data-slot="open-link"]')).toHaveCount(0);
});

test("every filter and the chip round-trip through the URL and survive a reload", async ({ page }) => {
  await holder.signIn(page);
  const url = `/en/admin/audit-log?q=req-x&group=sales&actor=system&from=2099-10-24&to=2099-10-25&entityType=order&entityId=${GHOST_USER}`;
  await gotoHydrated(page, url);
  const expectFilters = async () => {
    const search = new URL(page.url()).searchParams;
    expect(Object.fromEntries(search)).toEqual({ q: "req-x", group: "sales", actor: "system", from: "2099-10-24", to: "2099-10-25", entityType: "order", entityId: GHOST_USER });
    await expect(page.getByRole("searchbox")).toHaveValue("req-x");
    await expect(page.locator('[data-slot="audit-chip"]')).toBeVisible();
    await expect(page.locator('[data-slot="audit-clear"]')).toBeVisible();
  };
  await expectFilters();
  await page.reload();
  await expect(page.locator('[data-slot="audit-chip"]')).toBeVisible();
  await expectFilters();
  await page.locator('[data-slot="audit-clear"]').click();
  await expect(page).toHaveURL(/\/admin\/audit-log$/);
});

test("the page's reads leave the audit table unchanged, and all three endpoints are private no-store", async ({ page }) => {
  const count = async () => Number((await pool.query("SELECT count(*)::int AS n FROM admin_audit_events")).rows[0].n);
  const before = await count();
  await holder.signIn(page);
  await gotoHydrated(page, "/en/admin/audit-log");
  await expect(page.locator('[data-slot="audit-event"]').first()).toBeVisible();
  await gotoHydrated(page, "/en/admin/audit-log?group=catalog");
  await expect(page.locator('[data-slot="audit-event"]').first()).toBeVisible();
  await gotoHydrated(page, "/en/admin/audit-log");
  await page.locator('[data-slot="audit-next"]').click();
  await expect(page).toHaveURL(/cursor=/);
  await gotoHydrated(page, "/en/admin/audit-log");
  for (const text of ["Bottle size prices changed", "promoted", "Telegram alerts stopped"]) await cardOf(page, text).locator('[data-slot="details-toggle"]').click();
  await expect(page.locator('[data-slot="detail-key"]')).toHaveCount(3);
  const id = (await pool.query("SELECT id FROM admin_audit_events WHERE action = 'e2e.page' LIMIT 1")).rows[0].id as string;
  for (const path of ["", "/actors", `/${id}`]) {
    const response = await page.request.get(`${origin()}${URL_PATH}${path}`);
    expect([response.status(), response.headers()["cache-control"]], path).toEqual([200, "private, no-store"]);
  }
  expect(await count()).toBe(before);
});

test("the loading, empty, filtered-empty, error and detail-failure states", async ({ page }) => {
  await holder.signIn(page);
  // Loading: the list read is held back.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(`**${URL_PATH}`, async (route) => {
    await held;
    await route.continue();
  });
  const navigation = gotoHydrated(page, "/en/admin/audit-log");
  await expect(page.locator('[data-slot="audit-skeleton"] > li')).toHaveCount(5);
  release();
  await navigation;
  await expect(page.locator('[data-slot="audit-event"]').first()).toBeVisible();
  await page.unroute(`**${URL_PATH}`);
  // Empty: no events at all.
  await page.route(`**${URL_PATH}`, (route) => route.fulfill({ json: { items: [], targets: { user: {}, role: {}, order: {}, perfume: {} }, nextCursor: null, previousCursor: null } }));
  await gotoHydrated(page, "/en/admin/audit-log");
  await expect(page.locator('[data-slot="audit-empty"]')).toContainText("No audit events yet.");
  await expect(page.locator('[data-slot="audit-clear"]')).toHaveCount(0);
  // Filtered-empty.
  await gotoHydrated(page, "/en/admin/audit-log?q=nothing");
  await expect(page.locator('[data-slot="audit-empty"]')).toContainText("No events match these filters.");
  await page.unroute(`**${URL_PATH}`);
  // Error with Retry.
  let failing = true;
  await page.route(`**${URL_PATH}`, (route) => (failing ? route.fulfill({ status: 500, json: { statusCode: 500, data: { code: "internal-error" } } }) : route.continue()));
  await gotoHydrated(page, "/en/admin/audit-log");
  await expect(page.getByRole("alert")).toContainText("The audit log could not be loaded.");
  failing = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator('[data-slot="audit-event"]').first()).toBeVisible();
  await page.unroute(`**${URL_PATH}`);
  // A detail request failure stays in the panel.
  await page.route(`**${URL_PATH}/*`, (route) => route.fulfill({ status: 500, json: { statusCode: 500, data: { code: "internal-error" } } }));
  const card = cardOf(page, "Telegram alerts stopped");
  await card.locator('[data-slot="details-toggle"]').click();
  await expect(card.locator('[data-slot="details-error"]')).toContainText("The details could not be loaded.");
  await expect(page.locator('[data-slot="audit-event"]').first()).toBeVisible();
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the feed, an open panel and every state pass axe with no horizontal scroll`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await holder.signIn(page);
        const prefix = locale === "en" ? "/en" : "";
        const open = async (query = "") => {
          await gotoHydrated(page, `${prefix}/admin/audit-log${query}`);
          await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
        };
        await open();
        await expect(page.locator('[data-slot="audit-event"]').first()).toBeVisible();
        await axeClean(page, "feed");
        expect(await noHorizontalScroll(page)).toBe(true);
        const prices = page.locator('[data-slot="audit-event"]').filter({ has: page.locator('[data-slot="details-toggle"]') }).first();
        await prices.locator('[data-slot="details-toggle"]').click();
        await expect(prices.locator('[data-slot="details-content"]')).toBeVisible();
        await axeClean(page, "open panel");
        expect(await noHorizontalScroll(page)).toBe(true);
        await open(`?entityType=order&entityId=${GHOST_USER}&group=sales`);
        await expect(page.locator('[data-slot="audit-empty"]')).toBeVisible();
        await axeClean(page, "filtered empty with chip");
        expect(await noHorizontalScroll(page)).toBe(true);
        await page.route(`**${URL_PATH}`, (route) => route.fulfill({ status: 500, json: { statusCode: 500, data: { code: "internal-error" } } }));
        await open();
        await expect(page.getByRole("alert")).toBeVisible();
        await axeClean(page, "error");
        await page.unroute(`**${URL_PATH}`);
      });
    }
  }
}
