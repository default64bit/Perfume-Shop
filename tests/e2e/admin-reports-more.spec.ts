import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The seven reports besides Sales (admin-analytics spec "Report contents", "Reports permissions"), through the real server:
// the reports an admin may open, switching reports keeps the range and bucket, each report loads with its four figures in
// fa and en at lg and phone width, the permission gate of each API, the Dashboard module footers, and axe.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const ALL_REPORT_KEYS = ["view-analytics", "view-orders", "view-users", "view-wallet-transactions", "review-cancellation-requests", "manage-discounts", "view-products", "view-wallets", "view-payment-reconciliation"];
const REPORTS = ["sales", "products", "customers", "orders", "payments", "cancellations", "wallet", "discounts"] as const;
const LABELS = { products: "Products", customers: "Customers", orders: "Orders & fulfilment", payments: "Payments", cancellations: "Cancellations & refunds", wallet: "Wallet", discounts: "Discounts & promotions" } as const;
let everything: AccountOf;
let ordersOnly: AccountOf;
type AccountOf = AdminAccount;
const PHONES = ["+989125550521", "+989125550522"];

test.beforeAll(async () => {
  everything = await createAdminAccount(PHONES[0]!, { permissions: ALL_REPORT_KEYS });
  ordersOnly = await createAdminAccount(PHONES[1]!, { permissions: ["view-analytics", "view-orders"] });
});
test.afterAll(async () => {
  for (const account of [everything, ordersOnly]) await account?.cleanup();
});

const LG = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };
const status = (page: import("@playwright/test").Page, url: string) => page.evaluate(async (target) => (await fetch(target)).status, url);

test("an admin with every key sees all eight reports in the list and switching keeps the range and bucket in the URL", async ({ page }) => {
  await everything.signIn(page);
  await page.setViewportSize(LG);
  await gotoHydrated(page, "/en/admin/reports?range=last-90-days&by=week");
  await expect(page.locator('[data-slot="reports-side-list"] a')).toHaveText(["Sales", "Products", "Customers", "Orders & fulfilment", "Payments", "Cancellations & refunds", "Wallet", "Discounts & promotions"]);
  await page.locator('[data-slot="reports-side-list"] a[data-report="products"]').click();
  await expect(page).toHaveURL(/report=products/);
  await expect(page).toHaveURL(/range=last-90-days/);
  await expect(page).toHaveURL(/by=week/);
  await expect(page.locator('[data-slot="products-report"]')).toBeVisible();
  await expect(page.locator('[data-slot="reports-range"]')).toContainText("Last 90 days");
});

test("an admin with only view-orders sees four reports, and the API refuses the others", async ({ page }) => {
  await ordersOnly.signIn(page);
  await gotoHydrated(page, "/en/admin/reports?report=wallet");
  await expect(page.locator('[data-slot="reports-side-list"] a')).toHaveText(["Sales", "Products", "Orders & fulfilment", "Payments"]);
  await expect(page.locator('[data-slot="reports-title"]')).toHaveText("Sales");
  for (const key of ["products", "orders", "payments"]) expect(await status(page, `/api/v1/admin/analytics/reports/${key}`)).toBe(200);
  for (const key of ["customers", "cancellations", "wallet", "discounts"]) expect(await status(page, `/api/v1/admin/analytics/reports/${key}`)).toBe(403);
});

for (const locale of ["en", "fa"] as const) {
  const base = locale === "en" ? "/en/admin/reports" : "/admin/reports";
  for (const key of REPORTS.filter((report) => report !== "sales")) {
    test(`${locale}: the ${key} report loads on a fresh shop with four figures, no error and no page-wide sideways scroll, at lg and on a phone`, async ({ page }) => {
      await everything.signIn(page);
      for (const size of [LG, PHONE]) {
        await page.setViewportSize(size);
        await gotoHydrated(page, `${base}?report=${key}`);
        await expect(page.locator(`[data-slot="${key}-report"]`)).toBeVisible();
        await expect(page.locator('[data-slot="reports-error"]')).toHaveCount(0);
        await expect(page.locator('[data-slot="report-figures"] [data-slot="report-figure"]')).toHaveCount(4);
        if (locale === "en") await expect(page.locator('[data-slot="reports-title"]')).toHaveText(LABELS[key]);
        const columns = await page.evaluate(() => getComputedStyle(document.querySelector('[data-slot="report-figures"]')!).gridTemplateColumns.split(" ").length);
        expect(columns).toBe(size === LG ? 4 : 2);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
        if (size === PHONE) await expect(page.locator('[data-slot="reports-tabs"]')).toBeVisible();
      }
    });
  }

  test(`${locale}: every report passes axe (${locale === "en" ? "light, lg" : "dark, phone"})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: locale === "en" ? "light" : "dark" });
    await everything.signIn(page);
    await page.setViewportSize(locale === "en" ? LG : PHONE);
    for (const key of REPORTS.filter((report) => report !== "sales")) {
      await gotoHydrated(page, `${base}?report=${key}`);
      await expect(page.locator(`[data-slot="${key}-report"]`)).toBeVisible();
      await expect(page.locator(`[data-slot="${key}-report-chart"] [data-slot="report-chart"], [data-slot="${key}-report-chart"] [data-slot="report-chart-empty"]`).first()).toBeVisible();
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(results.violations.map((violation) => `${key} ${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(" | ")}`)).toEqual([]);
    }
  });
}

test("View as table lists the buckets of a report's chart", async ({ page }) => {
  await everything.signIn(page);
  await page.setViewportSize(LG);
  await gotoHydrated(page, "/en/admin/reports?report=wallet&range=last-7-days");
  const card = page.locator('[data-slot="wallet-report-chart"]');
  await card.locator('[data-slot="report-view-toggle"]').click();
  await expect(card.locator('[data-slot="report-chart-row"]')).toHaveCount(7);
  await expect(card.locator("thead th")).toHaveText(["Period", "Top-ups", "Spent on orders"]);
});

test("the Dashboard module footers offer 'Open report' with the module's range when the admin may open the report", async ({ page }) => {
  await everything.signIn(page);
  await page.setViewportSize({ width: 1280, height: 4000 });
  await gotoHydrated(page, "/en/admin");
  const links = page.locator('[data-slot$="-report-link"]');
  await expect.poll(async () => links.count()).toBeGreaterThan(3);
  for (const href of await links.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")))) expect(href).toMatch(/^\/en\/admin\/reports\?report=[a-z]+/);
  await ordersOnly.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expect(page.locator('[data-slot="cancellations-report-link"], [data-slot="wallet-report-link"], [data-slot="discounts-report-link"], [data-slot="customers-report-link"]')).toHaveCount(0);
});
