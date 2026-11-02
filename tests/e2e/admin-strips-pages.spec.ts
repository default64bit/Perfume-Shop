import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The analytics strips of Products, product edit, Reviews, Cancellation requests, Payment reconciliation, Wallets, Discounts and the
// discount code and promotion dialogs, through the real server (admin-analytics spec "Analytics strips on admin pages"): the page's own
// key is enough, a figure that needs another key is left out without it, a queue figure applies its filter, and axe at both widths.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `e2estrips${Date.now().toString(36)}`;
let pool: pg.Pool;
let all: AdminAccount; // every page key, no extra keys
let withExtras: AdminAccount; // wallets + transactions, products + orders, reports
let wallets: AdminAccount;
let products: AdminAccount;
const ids = { brand: "", perfume: "", discount: "", promotion: "", shopper: "" };
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];

const LG = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };
const PAGE_KEYS = ["view-products", "moderate-reviews", "review-cancellation-requests", "view-payment-reconciliation", "view-wallets", "manage-discounts"];

test.beforeAll(async () => {
  all = await createAdminAccount("+989125550961", { permissions: PAGE_KEYS });
  withExtras = await createAdminAccount("+989125550962", { permissions: [...PAGE_KEYS, "view-orders", "view-wallet-transactions", "view-analytics"] });
  wallets = await createAdminAccount("+989125550963", { permissions: ["view-wallets"] });
  products = await createAdminAccount("+989125550964", { permissions: ["view-products"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  ids.brand = (await q("INSERT INTO brands (name_en, search_text) VALUES ($1, '') RETURNING id", [`${TAG} brand`]))[0]!.id as string;
  ids.perfume = (
    await q("INSERT INTO perfumes (brand_id, name_fa, name_en, description_fa, description_en, gender, temperature, search_text) VALUES ($1,'ع',$2,'d','d','both','warm','') RETURNING id", [ids.brand, `${TAG} perfume`])
  )[0]!.id as string;
  // The Wallets strip is hidden while no wallet exists.
  ids.shopper = (await q("INSERT INTO users (phone_e164, phone_verified_at) VALUES ('+989125550969', now()) RETURNING id"))[0]!.id as string;
  await q("INSERT INTO wallet_accounts (user_id, posted_balance_toman, held_total_toman) VALUES ($1, 500000, 100000)", [ids.shopper]);
  ids.discount = (await q("INSERT INTO discount_codes (code, percentage, starts_at, ends_at) VALUES ($1, 10, now() - interval '1 day', now() + interval '30 days') RETURNING id", [`${TAG}CODE`]))[0]!.id as string;
  ids.promotion = (
    await q("INSERT INTO promotions (title_fa, title_en, percentage, starts_at, ends_at) VALUES ('ا',$1,20, now() - interval '1 day', now() + interval '30 days') RETURNING id", [`${TAG} promo`])
  )[0]!.id as string;
});
test.afterAll(async () => {
  await q("DELETE FROM wallet_accounts WHERE user_id = $1", [ids.shopper]).catch(() => undefined);
  await q("DELETE FROM users WHERE id = $1", [ids.shopper]).catch(() => undefined);
  await q("DELETE FROM promotions WHERE id = $1", [ids.promotion]).catch(() => undefined);
  await q("DELETE FROM discount_codes WHERE id = $1", [ids.discount]).catch(() => undefined);
  await q("DELETE FROM perfumes WHERE id = $1", [ids.perfume]).catch(() => undefined);
  await q("DELETE FROM brands WHERE id = $1", [ids.brand]).catch(() => undefined);
  await pool?.end();
  for (const account of [all, withExtras, wallets, products]) await account?.cleanup();
});

const api = (page: import("@playwright/test").Page, url: string) => page.evaluate(async (target) => (await fetch(target)).status, url);
const figures = (page: import("@playwright/test").Page, strip: string) => page.locator(`[data-slot="analytics-strip"][data-strip="${strip}"] [data-slot="strip-figure"]`);

test("every strip needs only its page's key; a record strip needs an existing id", async ({ page }) => {
  await all.signIn(page);
  await gotoHydrated(page, "/en/admin/reviews");
  for (const key of ["products", "reviews", "cancellation-requests", "payment-reconciliation", "wallets", "discounts"]) {
    expect(await api(page, `/api/v1/admin/analytics/strips/${key}`), key).toBe(200);
  }
  expect(await api(page, `/api/v1/admin/analytics/strips/product?id=${ids.perfume}`)).toBe(200);
  expect(await api(page, `/api/v1/admin/analytics/strips/discount?id=${ids.discount}`)).toBe(200);
  expect(await api(page, `/api/v1/admin/analytics/strips/promotion?id=${ids.promotion}`)).toBe(200);
  expect(await api(page, "/api/v1/admin/analytics/strips/product")).toBe(404);
  expect(await api(page, "/api/v1/admin/analytics/strips/promotion?id=00000000-0000-4000-8000-000000000000")).toBe(404);
  // The users and orders strips need their own keys, which this admin lacks.
  expect(await api(page, "/api/v1/admin/analytics/strips/orders")).toBe(403);
  expect(await api(page, "/api/v1/admin/analytics/reports/wallet")).toBe(403);
  await wallets.signIn(page);
  await gotoHydrated(page, "/en/admin/wallets");
  expect(await api(page, "/api/v1/admin/analytics/strips/reviews")).toBe(403);
});

test("Wallets: Total balance and Total on hold alone without view-wallet-transactions, four figures with it and an Open report link", async ({ page }) => {
  await wallets.signIn(page);
  await page.setViewportSize(LG);
  await gotoHydrated(page, "/en/admin/wallets");
  await expect(figures(page, "wallets")).toHaveCount(2);
  await expect(figures(page, "wallets").locator('[data-slot="strip-window"]')).toHaveText(["Now", "Now"]);
  await expect(page.locator('[data-slot="analytics-strip-report-link"]')).toHaveCount(0);
  await withExtras.signIn(page);
  await gotoHydrated(page, "/en/admin/wallets");
  await expect(figures(page, "wallets")).toHaveCount(4);
  await expect(figures(page, "wallets").locator('[data-slot="strip-window"]')).toHaveText(["Now", "Now", "Last 30 days", "Last 30 days"]);
  expect(await page.locator('[data-slot="analytics-strip-report-link"]').getAttribute("href")).toContain("report=wallet");
});

test("Products: Published, Draft and Unavailable, with Perfumes with no sales only for view-orders; the product edit page shows its own strip", async ({ page }) => {
  await products.signIn(page);
  await page.setViewportSize(LG);
  await gotoHydrated(page, "/en/admin/products");
  await expect(figures(page, "products")).toHaveCount(3);
  await expect(figures(page, "products").locator("dt")).toHaveText(["Published", "Draft", "Unavailable"]);
  await gotoHydrated(page, `/en/admin/products/${ids.perfume}`);
  await expect(figures(page, "product")).toHaveCount(2);
  await expect(figures(page, "product").locator("dt")).toHaveText(["Favorites", "Average ranking"]);
  await withExtras.signIn(page);
  await gotoHydrated(page, "/en/admin/products");
  await expect(figures(page, "products")).toHaveCount(4);
  await expect(figures(page, "products").nth(3)).toContainText("Perfumes with no sales");
  await expect(figures(page, "products").nth(3)).toContainText("Last 90 days");
  await gotoHydrated(page, `/en/admin/products/${ids.perfume}`);
  await expect(figures(page, "product")).toHaveCount(4);
  await expect(figures(page, "product").locator("dt")).toHaveText(["Bottles sold", "Net sales", "Favorites", "Average ranking"]);
});

test("Reviews and Cancellation requests: the Pending figure applies the pending queue and clears the search", async ({ page }) => {
  await all.signIn(page);
  await page.setViewportSize(LG);
  await gotoHydrated(page, `/en/admin/reviews?status=verified&q=${TAG}`);
  await expect(figures(page, "reviews")).toHaveCount(3);
  await expect(figures(page, "reviews").locator("dt")).toHaveText(["Pending", "Average ranking", "Low rankings (1–2)"]);
  await expect(page.locator('[data-slot="analytics-strip-report-link"]')).toHaveCount(0);
  await page.locator('[data-figure="pending"] [data-slot="strip-figure-select"]').click();
  await expect(page).toHaveURL(/\/en\/admin\/reviews(\?(?!.*q=).*)?$/);
  await gotoHydrated(page, `/en/admin/cancellation-requests?tab=approved&q=${TAG}`);
  await expect(figures(page, "cancellation-requests")).toHaveCount(4);
  await page.locator('[data-figure="pending"] [data-slot="strip-figure-select"]').click();
  await expect(page).not.toHaveURL(/q=/);
  await expect(page.getByRole("tab", { name: /^Pending/ })).toHaveAttribute("aria-selected", "true");
});

test("Payment reconciliation: Needs review applies the Open tab; the matching Payments report opens only with view-orders and view-analytics", async ({ page }) => {
  await all.signIn(page);
  await page.setViewportSize(LG);
  await gotoHydrated(page, "/en/admin/payment-reconciliation?tab=resolved");
  await expect(figures(page, "payment-reconciliation")).toHaveCount(3);
  await expect(page.locator('[data-slot="analytics-strip-report-link"]')).toHaveCount(0);
  await page.locator('[data-figure="needsReview"] [data-slot="strip-figure-select"]').click();
  await expect(page.getByRole("tab", { name: /^Open/ })).toHaveAttribute("aria-selected", "true");
  await withExtras.signIn(page);
  await gotoHydrated(page, "/en/admin/payment-reconciliation");
  expect(await page.locator('[data-slot="analytics-strip-report-link"]').getAttribute("href")).toContain("report=payments");
});

test("Discounts: the list strip, and the code and promotion dialogs show their own strip since they were created", async ({ page }) => {
  await all.signIn(page);
  await page.setViewportSize(LG);
  await gotoHydrated(page, "/en/admin/discounts");
  await expect(figures(page, "discounts")).toHaveCount(3);
  await expect(figures(page, "discounts").locator("dt")).toHaveText(["Discount given", "Orders with a code", "Promotion savings"]);
  await page.getByRole("button", { name: new RegExp(`Actions for ${TAG}CODE`, "i") }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const dialog = page.locator('[data-slot="discount-dialog"]');
  await expect(figures(page, "discount")).toHaveCount(3);
  await expect(dialog.locator('[data-slot="strip-window"]').first()).toHaveText("Since the code was created");
  await expect(dialog.locator('[data-figure="redemptions"] [data-slot="strip-now-value"]')).toHaveText("0");
  await page.keyboard.press("Escape");
  await gotoHydrated(page, "/en/admin/discounts?tab=promotions");
  await page.getByRole("button", { name: new RegExp(`Actions for ${TAG} promo`, "i") }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await expect(figures(page, "promotion")).toHaveCount(3);
  await expect(page.locator('[data-slot="promotion-dialog"] [data-slot="strip-window"]').first()).toHaveText("Since it started");
});

test("the strips fold into Insights on a phone, closed by default", async ({ page }) => {
  await all.signIn(page);
  await page.setViewportSize(PHONE);
  await page.addInitScript(() => localStorage.removeItem("admin-insights-open"));
  await gotoHydrated(page, "/en/admin/reviews");
  const toggle = page.locator('[data-slot="analytics-strip-toggle"]');
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator('[data-slot="analytics-strip-body"]')).toBeHidden();
  await toggle.click();
  await expect(figures(page, "reviews").first()).toBeVisible();
});

for (const locale of ["en", "fa"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`${locale} · ${scheme}: the strips pass axe at lg and on a phone`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await withExtras.signIn(page);
      const base = locale === "en" ? "/en/admin" : "/admin";
      for (const size of [LG, PHONE]) {
        await page.setViewportSize(size);
        for (const path of ["reviews", "wallets", "cancellation-requests"]) {
          await gotoHydrated(page, `${base}/${path}`);
          if (size === PHONE) {
            const toggle = page.locator('[data-slot="analytics-strip-toggle"]');
            if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
          }
          await expect(figures(page, path).first()).toBeVisible();
          await expect(page.locator('[data-slot="analytics-strip-refresh"]')).toBeEnabled();
          await expect.poll(() => page.locator('[data-slot="analytics-strip-refresh"]').evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
          // Scoped to the strip: the empty tables around it are the pages' own.
          const results = await new AxeBuilder({ page }).include('[data-slot="analytics-strip"]').disableRules(["color-contrast"]).analyze();
          expect(results.violations.map((v) => `${path}: ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
        }
      }
    });
  }
}
