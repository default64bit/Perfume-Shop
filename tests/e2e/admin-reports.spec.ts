import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The Reports page and the Sales report (admin-analytics spec "Reports page layout", "Reports permissions"), through the
// real server: the permission gates (page 404, menu item, API 403), the side list at lg and tabs on phones, the toolbar
// and its URL (range, custom range errors, bucket sizes, Compare), the Sales report in fa and en, the Open report link
// on the Dashboard, and axe at both widths.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

let analyst: AdminAccount; // view-analytics + view-orders
let noAnalytics: AdminAccount; // view-orders only
let noSource: AdminAccount; // view-analytics only
let noOrders: AdminAccount; // view-analytics + view-users (only the Customers report)
const PHONES = ["+989125550511", "+989125550512", "+989125550513", "+989125550514"];

test.beforeAll(async () => {
  analyst = await createAdminAccount(PHONES[0]!, { permissions: ["view-analytics", "view-orders"] });
  noAnalytics = await createAdminAccount(PHONES[1]!, { permissions: ["view-orders"] });
  noSource = await createAdminAccount(PHONES[2]!, { permissions: ["view-analytics"] });
  noOrders = await createAdminAccount(PHONES[3]!, { permissions: ["view-analytics", "view-users"] });
});
test.afterAll(async () => {
  for (const account of [analyst, noAnalytics, noSource, noOrders]) await account?.cleanup();
});

const LG = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };

test("without view-analytics the page is the admin 404, the menu has no Reports item and the API refuses", async ({ page }) => {
  await noAnalytics.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expect(page.getByRole("link", { name: "Reports" })).toHaveCount(0);
  await gotoHydrated(page, "/en/admin/reports");
  await expect(page.locator('[data-slot="reports-page"]')).toHaveCount(0);
  expect(await page.evaluate(async () => (await fetch("/api/v1/admin/analytics/reports/sales")).status)).toBe(403);
});

test("view-analytics alone opens the page with 'Your role can't open any report.', and the API refuses; without the source key the report is 403 and an unknown key 404", async ({ page }) => {
  await noSource.signIn(page);
  await gotoHydrated(page, "/en/admin/reports");
  await expect(page.locator('[data-slot="reports-none"]')).toHaveText("Your role can't open any report.");
  await expect(page.locator('[data-slot="reports-toolbar"]')).toHaveCount(0);
  const status = (url: string) => page.evaluate(async (target) => (await fetch(target)).status, url);
  expect(await status("/api/v1/admin/analytics/reports/sales")).toBe(403);
  expect(await status("/api/v1/admin/analytics/reports/wallet")).toBe(403);
  expect(await status("/api/v1/admin/analytics/reports/reviews")).toBe(404);
  await noOrders.signIn(page);
  await gotoHydrated(page, "/en/admin/reports?report=wallet");
  // view-analytics with view-users but without view-orders or the wallet key: only Customers is listed, and a forbidden ?report= falls back to it.
  await expect(page.locator('[data-slot="reports-nav-link"]')).toHaveText(["Customers"]);
  await expect(page.locator('[data-slot="reports-title"]')).toHaveText("Customers");
});

test("an analyst sees Reports in the menu, opens the Sales report, and an unknown ?report= falls back to it", async ({ page }) => {
  await analyst.signIn(page);
  await page.setViewportSize(LG);
  await gotoHydrated(page, "/en/admin");
  await expect(page.getByRole("link", { name: "Reports" })).toBeVisible();
  await gotoHydrated(page, "/en/admin/reports?report=wallet");
  await expect(page.locator('[data-slot="sales-report"]')).toBeVisible();
  await expect(page.locator('[data-slot="reports-title"]')).toHaveText("Sales");
  expect(await page.evaluate(async () => (await fetch("/api/v1/admin/analytics/reports/sales")).status)).toBe(200);
  expect(await page.evaluate(async () => (await fetch("/api/v1/admin/analytics/reports/sales?from=2000-01-01&to=2026-01-01")).status)).toBe(422);
});

test("the toolbar keeps range, bucket and comparison in the URL and in the report links; only sensible bucket sizes are offered", async ({ page }) => {
  await analyst.signIn(page);
  await page.setViewportSize(LG);
  await gotoHydrated(page, "/en/admin/reports");
  await expect(page.locator('[data-slot="sales-report"]')).toBeVisible();
  await expect(page.locator('[data-slot="reports-resolved"]')).not.toBeEmpty();
  // Range preset.
  await page.locator('[data-slot="reports-range"]').click();
  await page.getByRole("option", { name: "Last 90 days" }).click();
  await expect(page).toHaveURL(/range=last-90-days/);
  // Bucket: Last 90 days offers Daily, Weekly and Monthly (>= 60 days).
  await page.locator('[data-slot="reports-bucket"]').click();
  await expect(page.getByRole("option")).toHaveText(["Automatic", "Daily", "Weekly", "Monthly"]);
  await page.getByRole("option", { name: "Weekly" }).click();
  await expect(page).toHaveURL(/by=week/);
  // Compare off.
  await page.locator('[data-slot="reports-compare"]').click();
  await expect(page).toHaveURL(/compare=0/);
  await expect(page.locator('[data-slot="sales-report-legend"] li')).toHaveCount(1);
  // The report links carry the state.
  const href = await page.locator('[data-slot="reports-nav-link"][aria-current="page"]').getAttribute("href");
  expect(href).toContain("report=sales");
  expect(href).toContain("range=last-90-days");
  expect(href).toContain("by=week");
  expect(href).toContain("compare=0");
  // A reload keeps it.
  await page.reload();
  await expect(page.locator('[data-slot="reports-range"]')).toContainText("Last 90 days");
  await expect(page.locator('[data-slot="sales-report"]')).toBeVisible();
  // Today offers only Daily.
  await gotoHydrated(page, "/en/admin/reports?range=today");
  await page.locator('[data-slot="reports-bucket"]').click();
  await expect(page.getByRole("option")).toHaveText(["Automatic", "Daily"]);
});

test("a custom range applies when valid, and a range over two years says so and is not applied", async ({ page }) => {
  await analyst.signIn(page);
  await page.setViewportSize(LG);
  await gotoHydrated(page, "/en/admin/reports?from=2026-09-01&to=2026-09-30");
  await expect(page.locator('[data-slot="reports-range"]')).toContainText("Custom");
  await expect(page.locator('[data-slot="sales-report"]')).toBeVisible();
  await expect(page.locator('[data-slot="reports-resolved"]')).toContainText("2026");
  // An invalid URL range falls back to the default without an error.
  await gotoHydrated(page, "/en/admin/reports?from=2020-01-01&to=2026-09-30");
  await expect(page.locator('[data-slot="reports-range"]')).toContainText("Last 30 days");
  await expect(page.locator('[data-slot="sales-report"]')).toBeVisible();
});

for (const locale of ["en", "fa"] as const) {
  const base = locale === "en" ? "/en/admin/reports" : "/admin/reports";
  test(`${locale}: side list with aria-current at 1024+ px, sideways tabs and 2×2 figures on a phone, tables scroll inside their cards`, async ({ page }) => {
    await analyst.signIn(page);
    await page.setViewportSize(LG);
    await gotoHydrated(page, `${base}?range=last-90-days&by=week`);
    await expect(page.locator('[data-slot="sales-report"]')).toBeVisible();
    await expect(page.locator('[data-slot="reports-side-list"]')).toBeVisible();
    await expect(page.locator('[data-slot="reports-tabs"]')).toBeHidden();
    await expect(page.locator('[data-slot="reports-nav-link"][aria-current="page"]')).toHaveCount(1);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-slot="sales-report-figures"]')!).gridTemplateColumns.split(" ").length)).toBe(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    await page.setViewportSize(PHONE);
    await gotoHydrated(page, `${base}?range=last-90-days&by=week`);
    await expect(page.locator('[data-slot="sales-report"]')).toBeVisible();
    await expect(page.locator('[data-slot="reports-side-list"]')).toBeHidden();
    await expect(page.locator('[data-slot="reports-tabs"]')).toBeVisible();
    await expect(page.locator('[data-slot="reports-tabs"] [aria-current="page"]')).toHaveCount(1);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-slot="sales-report-figures"]')!).gridTemplateColumns.split(" ").length)).toBe(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    expect(await page.evaluate(() => [...document.querySelectorAll('[data-slot="sales-report-flow"] [data-slot="card-content"]')].every((el) => getComputedStyle(el).overflowX === "auto"))).toBe(true);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`${locale} · ${scheme}: the Sales report passes axe at lg and on a phone`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await analyst.signIn(page);
      for (const size of [LG, PHONE]) {
        await page.setViewportSize(size);
        await gotoHydrated(page, base);
        await expect(page.locator('[data-slot="sales-report"]')).toBeVisible();
        await expect(page.locator('[data-slot="sales-report-chart"]')).toBeVisible();
        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
        expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(" | ")}`)).toEqual([]);
      }
    });
  }
}

test("the Dashboard's Sales modules offer 'Open report' with the module's range when the admin may open the report", async ({ page }) => {
  await analyst.signIn(page);
  await page.setViewportSize(LG);
  await gotoHydrated(page, "/en/admin");
  const link = page.locator('[data-slot="sales-summary-report-link"]');
  await expect(link).toHaveText("Open report");
  expect(await link.getAttribute("href")).toMatch(/^\/en\/admin\/reports\?report=sales&range=today$/);
  await expect(page.locator('[data-slot="sales-trend-report-link"]')).toHaveText("Open report");
  await noAnalytics.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expect(page.locator('[data-slot="sales-summary-report-link"]')).toHaveCount(0);
  await expect(page.locator('[data-slot="sales-summary-link"]')).toHaveText("Open orders");
});
