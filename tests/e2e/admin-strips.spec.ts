import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";
import { createOrderFactory } from "../fixtures/order-factory";

// The analytics strip on the Orders and Users pages through the real server (admin-analytics spec "Analytics strips on admin
// pages"): the strip ignores the table's search and filters, a clickable figure applies its filter, the page's own permission is
// enough, and on a phone it folds into "Insights". Orders and users are created for the run and removed after.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `e2estrip${Date.now().toString(36)}`;
let ordersOnly: AdminAccount; // view-orders only
let usersOnly: AdminAccount; // view-users only
let analyst: AdminAccount; // both, and view-analytics
let pool: pg.Pool;
const created = { orders: [] as string[], users: [] as string[] };
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];

const LG = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };

test.beforeAll(async () => {
  ordersOnly = await createAdminAccount("+989125550951", { permissions: ["view-orders"] });
  usersOnly = await createAdminAccount("+989125550952", { permissions: ["view-users"] });
  analyst = await createAdminAccount("+989125550953", { permissions: ["view-orders", "view-users", "view-analytics"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const f = createOrderFactory(q as never);
  const buyer = await f.user();
  const disabled = await f.user();
  await q("UPDATE users SET status = 'disabled' WHERE id = $1", [disabled]);
  created.users.push(buyer, disabled);
  for (const state of ["paid", "paid", "shipped"] as const) {
    const order = await f.order({ userId: buyer, state, paidAt: new Date() });
    await q("UPDATE orders SET purchaser_given_name = $2 WHERE id = $1", [order.id, TAG]);
    created.orders.push(order.id);
  }
});
test.afterAll(async () => {
  for (const sql of ["DELETE FROM order_state_history WHERE order_id = ANY($1)", "DELETE FROM order_items WHERE order_id = ANY($1)", "DELETE FROM orders WHERE id = ANY($1)"]) await q(sql, [created.orders]).catch(() => undefined);
  await q("DELETE FROM users WHERE id = ANY($1)", [created.users]).catch(() => undefined);
  await q("DELETE FROM perfumes WHERE name_en = 'Factory perfume' AND id NOT IN (SELECT perfume_id FROM order_items)").catch(() => undefined);
  await q("DELETE FROM brands WHERE name_en LIKE 'Factory brand %' AND id NOT IN (SELECT brand_id FROM perfumes)").catch(() => undefined);
  await q("DELETE FROM media_objects WHERE object_key LIKE 'order-factory/%' AND id NOT IN (SELECT image_media_object_id FROM order_items)").catch(() => undefined);
  await pool?.end();
  for (const account of [ordersOnly, usersOnly, analyst]) await account?.cleanup();
});

const api = (page: import("@playwright/test").Page, url: string) => page.evaluate(async (target) => (await fetch(target)).status, url);
const stripRequests = (page: import("@playwright/test").Page, key: string) => {
  const urls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes(`/api/v1/admin/analytics/strips/${key}`)) urls.push(request.url());
  });
  return urls;
};
const figureValue = async (page: import("@playwright/test").Page, key: string) =>
  (await page.locator(`[data-slot="strip-figure"][data-figure="${key}"]`).locator('[data-slot="strip-now-value"], [data-slot="sales-summary-value"]').first().innerText()).replace(/\D/g, "");

test("the strip needs only the page's key: 200 with it, 403 without, 404 for an unknown strip", async ({ page }) => {
  await ordersOnly.signIn(page);
  await gotoHydrated(page, "/en/admin/orders");
  expect(await api(page, "/api/v1/admin/analytics/strips/orders")).toBe(200);
  expect(await api(page, "/api/v1/admin/analytics/strips/users")).toBe(403);
  expect(await api(page, "/api/v1/admin/analytics/strips/nope")).toBe(404);
  expect(await api(page, "/api/v1/admin/analytics/reports/orders")).toBe(403);
  await usersOnly.signIn(page);
  await gotoHydrated(page, "/en/admin/users");
  expect(await api(page, "/api/v1/admin/analytics/strips/users")).toBe(200);
  expect(await api(page, "/api/v1/admin/analytics/strips/orders")).toBe(403);
});

test("Orders: the strip ignores the table's search and filters, and Awaiting processing applies the All tab with state Paid", async ({ page }) => {
  await ordersOnly.signIn(page);
  await page.setViewportSize(LG);
  const requests = stripRequests(page, "orders");
  await gotoHydrated(page, `/en/admin/orders?tab=all&state=shipped&q=${TAG}`);
  const strip = page.locator('[data-slot="analytics-strip"][data-strip="orders"]');
  await expect(strip).toBeVisible();
  await expect(strip.locator('[data-slot="strip-figure"]')).toHaveCount(4);
  await expect(strip.locator('[data-slot="strip-window"]')).toHaveText(["Today", "Today", "Now", "Last 30 days"]);
  // Filtered to one shipped order, yet the strip counts the whole shop: at least our two Paid orders await processing.
  expect(Number(await figureValue(page, "awaitingProcessing"))).toBeGreaterThanOrEqual(2);
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.every((url) => new URL(url).search === "")).toBe(true);
  // Only Awaiting processing is clickable; the click replaces the filters.
  await expect(strip.locator('[data-slot="strip-figure-select"]')).toHaveCount(1);
  await strip.locator('[data-figure="awaitingProcessing"] [data-slot="strip-figure-select"]').click();
  await expect(page).toHaveURL(/state=paid/);
  expect(new URL(page.url()).searchParams.get("q")).toBeNull();
  expect(new URL(page.url()).searchParams.get("tab")).toBe("all");
  // The figure and the list it opens count the same orders.
  const awaiting = Number(await figureValue(page, "awaitingProcessing"));
  const total = await page.evaluate(async () => ((await (await fetch("/api/v1/admin/orders?tab=all&state=paid")).json()) as { total: number }).total);
  expect(awaiting).toBe(total);
  expect(requests.every((url) => new URL(url).search === "")).toBe(true);
});

test("Users: the strip ignores the table's search, and Disabled applies the disabled filter", async ({ page }) => {
  await usersOnly.signIn(page);
  await page.setViewportSize(LG);
  const requests = stripRequests(page, "users");
  await gotoHydrated(page, "/en/admin/users?q=zzz-nobody&type=admin");
  const strip = page.locator('[data-slot="analytics-strip"][data-strip="users"]');
  await expect(strip).toBeVisible();
  await expect(strip.locator('[data-slot="strip-window"]')).toHaveText(["Last 30 days", "Now", "Now", "Now"]);
  await expect(strip.locator('[data-slot="accounts-sparkline"]')).toBeVisible();
  expect(Number(await figureValue(page, "totalAccounts"))).toBeGreaterThanOrEqual(3); // the three admins of this spec and the shoppers
  expect(requests.every((url) => new URL(url).search === "")).toBe(true);
  // The strip sits above the search toolbar.
  const strips = await strip.boundingBox();
  const toolbar = await page.locator('[role="search"]').boundingBox();
  expect(strips!.y).toBeLessThan(toolbar!.y);
  await strip.locator('[data-figure="disabledAccounts"] [data-slot="strip-figure-select"]').click();
  await expect(page).toHaveURL(/status=disabled/);
  expect(new URL(page.url()).searchParams.get("q")).toBeNull();
  expect(new URL(page.url()).searchParams.get("type")).toBeNull();
  const disabled = Number(await figureValue(page, "disabledAccounts"));
  const total = await page.evaluate(async () => ((await (await fetch("/api/v1/admin/users?status=disabled")).json()) as { total: number }).total);
  expect(disabled).toBe(total);
});

test("Open report appears with view-analytics only, and opens the matching report", async ({ page }) => {
  await ordersOnly.signIn(page);
  await gotoHydrated(page, "/en/admin/orders");
  await expect(page.locator('[data-slot="analytics-strip"]')).toBeVisible();
  await expect(page.locator('[data-slot="analytics-strip-report-link"]')).toHaveCount(0);
  await analyst.signIn(page);
  await gotoHydrated(page, "/en/admin/orders");
  await page.locator('[data-slot="analytics-strip-report-link"]').click();
  await expect(page).toHaveURL(/\/admin\/reports\?.*report=orders/);
  await gotoHydrated(page, "/en/admin/users");
  expect(await page.locator('[data-slot="analytics-strip-report-link"]').getAttribute("href")).toContain("report=customers");
});

test("on a phone the strip folds into a closed Insights row that remembers being opened; from 768 px it is always open", async ({ page }) => {
  await ordersOnly.signIn(page);
  await page.setViewportSize(PHONE);
  await gotoHydrated(page, "/en/admin/orders");
  const toggle = page.locator('[data-slot="analytics-strip-toggle"]');
  const body = page.locator('[data-slot="analytics-strip-body"]');
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveText("Insights");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(body).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(body).toBeVisible();
  await expect(page.locator('[data-slot="strip-figure"]')).toHaveCount(4);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-slot="analytics-strip-figures"]')!).gridTemplateColumns.split(" ").length)).toBe(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  // Remembered in this browser, on the other page too.
  await page.reload();
  await expect(page.locator('[data-slot="analytics-strip-toggle"]')).toHaveAttribute("aria-expanded", "true");
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(toggle).toBeHidden();
  await expect(body).toBeVisible();
  await page.setViewportSize(PHONE);
  await toggle.click();
  await expect(body).toBeHidden();
  await page.reload();
  await expect(page.locator('[data-slot="analytics-strip-toggle"]')).toHaveAttribute("aria-expanded", "false");
});

for (const locale of ["en", "fa"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`${locale} · ${scheme}: the Orders and Users pages with their strip pass axe at lg and on a phone`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await analyst.signIn(page);
      for (const size of [LG, PHONE]) {
        await page.setViewportSize(size);
        for (const path of ["orders?tab=all", "users"]) {
          await gotoHydrated(page, `${locale === "en" ? "/en" : ""}/admin/${path}`);
          if (size === PHONE) {
            const toggle = page.locator('[data-slot="analytics-strip-toggle"]');
            if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
          }
          await expect(page.locator('[data-slot="strip-figure"]')).toHaveCount(4);
          await expect(page.locator('[data-slot="analytics-strip-updated"]')).toContainText(/\d|[۰-۹]/);
          // Refresh is dimmed and fading in while the first load ends; axe reads the colours once it has settled.
          const refresh = page.locator('[data-slot="analytics-strip-refresh"]');
          await expect(refresh).toBeEnabled();
          await expect.poll(() => refresh.evaluate((element) => getComputedStyle(element).opacity)).toBe("1");
          // The breadcrumb's contrast is the admin shell's own (the other admin specs leave it out); the strip and the rest are checked.
          const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).exclude("[data-slot='breadcrumb-item']").analyze();
          expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(" | ")}`)).toEqual([]);
        }
      }
    });
  }
}
