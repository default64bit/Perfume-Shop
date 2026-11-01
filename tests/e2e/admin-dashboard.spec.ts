import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { removeTestAccount, signInThroughApi } from "./support/profile-session";
import { expect, test } from "./support/test";
import { createOrderFactory } from "../fixtures/order-factory";

// The admin Dashboard with the Needs attention module (admin-dashboard spec "Needs attention", "Default layout",
// "Grid"), through the real server: the default layout per role, the message for a role with no modules, the
// module's counts against the menu badges, a refetch on focus, the 6 / 2 / 1 column grid, the guards, and axe in
// both locales, both colour schemes and two screen sizes.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const SHOPPER_PHONE = "+989125550271";
let all: AdminAccount;
let reviewsOnly: AdminAccount;
let brandsOnly: AdminAccount;
let ordersOnly: AdminAccount;
let pool: pg.Pool;
const created = { orders: [] as string[], users: [] as string[] };
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];

// One factory for the file: each factory numbers its own phones, so two would collide.
let orderFactory: ReturnType<typeof createOrderFactory> | undefined;
const orders = () => (orderFactory ??= createOrderFactory(q as never));

const row = (page: import("@playwright/test").Page, key: string) => page.locator(`[data-slot="needs-attention-row"][data-row="${key}"]`);
const countOf = async (page: import("@playwright/test").Page, key: string) => Number((await row(page, key).locator('[data-slot="needs-attention-count"]').getAttribute("aria-label"))!.replace(/\D/g, "") || 0);
const asciiDigits = (text: string) => Number(text.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/\D/g, "") || 0);

test.beforeAll(async () => {
  all = await createAdminAccount("+989125550272", { permissions: ["view-orders", "view-payment-reconciliation", "review-cancellation-requests", "moderate-reviews", "manage-shop-content", "view-users", "view-wallet-transactions", "manage-discounts"] });
  reviewsOnly = await createAdminAccount("+989125550273", { permissions: ["moderate-reviews"] });
  brandsOnly = await createAdminAccount("+989125550274", { permissions: ["manage-brands"] });
  ordersOnly = await createAdminAccount("+989125550275", { permissions: ["view-orders"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
});

test.afterAll(async () => {
  for (const sql of ["DELETE FROM order_items WHERE order_id = ANY($1)", "DELETE FROM orders WHERE id = ANY($1)"]) await q(sql, [created.orders]).catch(() => undefined);
  await q("DELETE FROM users WHERE id = ANY($1)", [created.users]).catch(() => undefined);
  await q("DELETE FROM perfumes WHERE name_en = 'Factory perfume' AND id NOT IN (SELECT perfume_id FROM order_items)").catch(() => undefined);
  await q("DELETE FROM brands WHERE name_en LIKE 'Factory brand %' AND id NOT IN (SELECT brand_id FROM perfumes)").catch(() => undefined);
  await removeTestAccount(SHOPPER_PHONE);
  for (const account of [all, reviewsOnly, brandsOnly, ordersOnly]) await account?.cleanup();
  await pool?.end();
});

test("first visit: Needs attention is full width, with a row for every queue the role may open, then Sales summary at a third", async ({ page }) => {
  await all.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dashboard");
  await expect(page.locator('[data-slot="dashboard-module"]')).toHaveCount(9);
  await expect(page.locator('[data-slot="dashboard-module"] h2')).toHaveText(["Needs attention", "Sales summary", "Order pipeline", "Payment health", "Sales trend", "Top perfumes", "Customers", "Cancellations", "Reviews"]);
  await expect(page.locator('[data-slot="needs-attention-row"]')).toHaveCount(6);
  expect(await page.locator('[data-slot="needs-attention-row"]').evaluateAll((rows) => rows.map((el) => (el as HTMLElement).dataset.row))).toEqual([
    "payments-needing-review",
    "refunds-awaiting-completion",
    "paid-orders-awaiting-processing",
    "cancellation-requests",
    "reviews-awaiting-moderation",
    "contact-messages",
  ]);
  await expect(page.locator('[data-slot="dashboard-module-updated"]').first()).toHaveText(/^Updated \d{1,2}:\d{2}/);
  await expect(page.locator('[data-slot="dashboard-module-refresh"]').first()).toBeVisible();
  await expect(page.locator('[data-slot="dashboard-grid"] > li').first()).toHaveAttribute("data-width", "full");
  await expect(page.locator('[data-slot="dashboard-grid"] > li').nth(1)).toHaveAttribute("data-width", "third");
});

test("an admin with only moderate-reviews sees Needs attention with the Reviews row, then the Reviews module, and nothing else", async ({ page }) => {
  await reviewsOnly.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expect(page.locator('[data-slot="dashboard-module"] h2')).toHaveText(["Needs attention", "Reviews"]);
  await expect(page.locator('[data-slot="needs-attention-row"]')).toHaveCount(1);
  await expect(row(page, "reviews-awaiting-moderation")).toBeVisible();
});

test("an admin whose role has no Dashboard module sees the message and no grid", async ({ page }) => {
  await brandsOnly.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expect(page.locator('[data-slot="dashboard-no-modules"]')).toHaveText("Your role has no Dashboard modules. Your pages are in the menu.");
  await expect(page.locator('[data-slot="dashboard-grid"]')).toHaveCount(0);
  await gotoHydrated(page, "/admin");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator('[data-slot="dashboard-no-modules"]')).toBeVisible();
});

test("the Orders rows add up to the Orders menu badge, and a change shows after the window regains focus", async ({ page }) => {
  const f = orders();
  const buyer = await f.user();
  created.users.push(buyer);
  const paid = await f.order({ userId: buyer, state: "paid" });
  const refund = await f.order({ userId: buyer, state: "cancelled", paidAt: new Date(Date.now() - 3_600_000) });
  created.orders.push(paid.id, refund.id);

  await ordersOnly.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expect(page.locator('[data-slot="needs-attention-row"]')).toHaveCount(2);
  const badge = page.locator('[data-slot="admin-nav-count"]').first();
  await expect(badge).toBeVisible();
  await page.waitForTimeout(900); // the count-up plays once
  const refunds = await countOf(page, "refunds-awaiting-completion");
  const paidCount = await countOf(page, "paid-orders-awaiting-processing");
  expect(refunds).toBeGreaterThanOrEqual(1);
  expect(paidCount).toBeGreaterThanOrEqual(1);
  const shown = (await badge.textContent())!.trim();
  expect(shown === "99+" ? refunds + paidCount > 99 : Number(shown)).toBe(shown === "99+" ? true : refunds + paidCount);
  // The links lead to the queue the row counts.
  await expect(row(page, "paid-orders-awaiting-processing").locator("a")).toHaveAttribute("href", "/en/admin/orders?tab=all&state=paid");
  await expect(row(page, "refunds-awaiting-completion").locator("a")).toHaveAttribute("href", "/en/admin/orders?flag=refund-pending");
  await expect(row(page, "refunds-awaiting-completion").locator('[data-slot="needs-attention-age"]')).toHaveText(/^oldest \d+ (min|h|d)$/);

  // Processing the order elsewhere, then returning to this tab: the module refetches on focus, never polled.
  await q("UPDATE orders SET state = 'processing' WHERE id = $1", [paid.id]);
  await page.evaluate(() => {
    // Leaving and returning to the tab: the focus manager refetches on the change back to visible.
    const state = (value: string) => Object.defineProperty(document, "visibilityState", { configurable: true, get: () => value });
    state("hidden");
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    state("visible");
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  });
  await expect.poll(async () => countOf(page, "paid-orders-awaiting-processing")).toBe(paidCount - 1);
});

test("Sales summary: today's paid order shows in Net sales, Paid orders and Average order value, and the range menu saves at once", async ({ page }) => {
  const f = orders();
  const buyer = await f.user();
  created.users.push(buyer);
  const sale = await f.order({ userId: buyer, state: "paid", paidAt: new Date(), deliveryChargeToman: 0, lines: [{ unitPriceToman: 1_234_000 }] });
  created.orders.push(sale.id);

  await ordersOnly.signIn(page);
  await gotoHydrated(page, "/en/admin");
  const card = page.locator('[data-dashboard-module="sales-summary"]');
  await expect(card.locator("h2")).toHaveText("Sales summary");
  await expect(card.locator('[data-slot="dashboard-range-current"]')).toHaveText("Today");
  await expect(card.locator('[data-slot="sales-summary-figure"]')).toHaveCount(3);
  // Choosing another range saves at once and refetches. (Today may be served from the server's 60 s cache, which
  // the module's first load above can have filled before this order existed, so the figures are read on Last 7 days.)
  const saved = page.waitForResponse((res) => res.url().endsWith("/api/v1/admin/account/dashboard/ranges/sales-summary") && res.request().method() === "PUT");
  await card.locator('[data-slot="dashboard-range-trigger"]').click();
  await page.getByRole("menuitemradio", { name: "Last 7 days" }).click();
  expect((await saved).status()).toBe(200);
  await expect(card.locator('[data-slot="dashboard-range-current"]')).toHaveText("Last 7 days");
  await page.waitForTimeout(900); // the count-up plays once
  const digits = async (index: number) => Number((await card.locator('[data-slot="sales-summary-value"]').nth(index).textContent())!.replace(/\D/g, "") || 0);
  expect(await digits(0)).toBeGreaterThanOrEqual(1_234_000);
  expect(await digits(1)).toBeGreaterThanOrEqual(1);
  expect(await digits(2)).toBeGreaterThan(0);

  // The choice survives a reload.
  await gotoHydrated(page, "/en/admin");
  await expect(page.locator('[data-dashboard-module="sales-summary"] [data-slot="dashboard-range-current"]')).toHaveText("Last 7 days");
  expect(await page.evaluate(async () => (await fetch("/api/v1/admin/account/dashboard")).json())).toMatchObject({ ranges: { "sales-summary": "last-7-days" } });
});

test("the Sales summary API: a guest is 401, an admin without view-orders 403, a bad range or module is refused, and every answer is no-store", async ({ page, request }) => {
  expect((await request.get("/api/v1/admin/analytics/modules/sales-summary")).status()).toBe(401);

  await reviewsOnly.signIn(page);
  const call = (url: string, method = "GET", body?: unknown) =>
    page.evaluate(
      async ([target, verb, payload]) => {
        const res = await fetch(target as string, { method: verb as string, headers: { "content-type": "application/json" }, body: payload ? JSON.stringify(payload) : undefined });
        return { status: res.status, cache: res.headers.get("cache-control") };
      },
      [url, method, body] as const,
    );
  expect((await call("/api/v1/admin/analytics/modules/sales-summary")).status).toBe(403);
  expect((await call("/api/v1/admin/account/dashboard/ranges/sales-summary", "PUT", { range: "today" })).status).toBe(403);

  await ordersOnly.signIn(page);
  const ok = await call("/api/v1/admin/analytics/modules/sales-summary?range=last-30-days");
  expect(ok.status).toBe(200);
  expect(ok.cache).toContain("no-store");
  expect((await call("/api/v1/admin/analytics/modules/sales-summary?range=garbage")).status).toBe(200); // falls back to the default range
  expect((await call("/api/v1/admin/account/dashboard/ranges/nope", "PUT", { range: "today" })).status).toBe(404);
  expect((await call("/api/v1/admin/account/dashboard/ranges/sales-summary", "PUT", { range: "this-year" })).status).toBe(422);
  expect((await call("/api/v1/admin/account/dashboard/ranges/needs-attention", "PUT", { range: "today" })).status).toBe(422);
});

test("the grid has six columns at lg, two on tablets and one on phones, with no inline styles", async ({ page }) => {
  await all.signIn(page);
  await gotoHydrated(page, "/en/admin");
  const columns = () => page.locator('[data-slot="dashboard-grid"]').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await columns()).toBe(6);
  await page.setViewportSize({ width: 800, height: 900 });
  expect(await columns()).toBe(2);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await columns()).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await expect(page.locator('[data-slot="dashboard-grid"] [style]')).toHaveCount(0);
});

test("the Dashboard API: a guest is 401, a shopper 403, an admin with no row 403 on the module, an unknown module 404, and every answer is no-store", async ({ page, request, browser }) => {
  expect((await request.get("/api/v1/admin/account/dashboard")).status()).toBe(401);
  expect((await request.get("/api/v1/admin/analytics/modules/needs-attention")).status()).toBe(401);
  const shopper = await browser.newContext();
  const shopperPage = await shopper.newPage();
  await shopperPage.goto("/api/health/live");
  await signInThroughApi(shopperPage, SHOPPER_PHONE);
  expect((await shopperPage.request.get("/api/v1/admin/account/dashboard")).status()).toBe(403);
  expect((await shopperPage.request.get("/api/v1/admin/analytics/modules/needs-attention")).status()).toBe(403);
  await shopper.close();

  await brandsOnly.signIn(page);
  const fetchStatus = (url: string) => page.evaluate(async (target) => (await fetch(target)).status, url);
  expect(await fetchStatus("/api/v1/admin/account/dashboard")).toBe(200);
  expect(await fetchStatus("/api/v1/admin/analytics/modules/needs-attention")).toBe(403);
  const prefs = await page.evaluate(async () => {
    const res = await fetch("/api/v1/admin/account/dashboard");
    return { body: await res.json(), cache: res.headers.get("cache-control") };
  });
  expect(prefs.cache).toContain("no-store");
  expect(prefs.body).toMatchObject({ modules: [], isDefault: true, chartStyle: "soft", arrangementUpdatedAt: null });

  await all.signIn(page);
  expect(await fetchStatus("/api/v1/admin/analytics/modules/nope")).toBe(404);
  const module = await page.evaluate(async () => {
    const res = await fetch("/api/v1/admin/analytics/modules/needs-attention");
    return { status: res.status, cache: res.headers.get("cache-control"), body: await res.json() };
  });
  expect(module.status).toBe(200);
  expect(module.cache).toContain("no-store");
  expect(module.body.rows).toHaveLength(6);
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the Dashboard passes axe, in the right direction, with Persian digits in fa`, async ({ page }) => {
        test.setTimeout(120_000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await all.signIn(page);
        await gotoHydrated(page, locale === "en" ? "/en/admin" : "/admin");
        await expect(page.locator('[data-slot="needs-attention-row"]').first()).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
        expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(scheme === "dark");
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        await page.waitForTimeout(900);
        const count = (await row(page, "reviews-awaiting-moderation").locator('[data-slot="needs-attention-count"]').textContent())!;
        if (locale === "fa") expect(count).toMatch(/^[۰-۹]+$/);
        else expect(count).toMatch(/^\d+$/);
        expect(asciiDigits(count)).toBeGreaterThanOrEqual(0);
        // The entrance plays once and holds its end state (fill mode), so wait for none to be running; none may loop.
        await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"));
        expect(await page.evaluate(() => document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().iterations === Infinity).length)).toBe(0);
        const results = await new AxeBuilder({ page }).exclude("[data-slot='breadcrumb-item']").analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
      });
    }
  }
}

test("Order pipeline and Payment health: the states, the oldest paid order, the rates, and an oldest-first link into Orders", async ({ page, request }) => {
  const f = orders();
  const buyer = await f.user();
  created.users.push(buyer);
  const waiting = await f.order({ userId: buyer, state: "paid", paidAt: new Date(Date.now() - 3 * 86_400_000) });
  created.orders.push(waiting.id);

  await ordersOnly.signIn(page);
  await gotoHydrated(page, "/en/admin");
  const pipeline = page.locator('[data-dashboard-module="order-pipeline"]');
  await expect(pipeline.locator("h2")).toHaveText("Order pipeline");
  await expect(pipeline.locator('[data-slot="dashboard-range-current"]')).toHaveText("Last 30 days");
  await expect(pipeline.locator('[data-slot="order-pipeline-status"]')).toHaveCount(8);
  await expect(pipeline.locator('[data-slot="order-pipeline-oldest-link"]')).toContainText(/\d+ d/);
  await pipeline.locator('[data-slot="order-pipeline-oldest-link"]').click();
  await expect(page).toHaveURL(/\/en\/admin\/orders\?.*state=paid/);
  await expect(page).toHaveURL(/sort=oldest/);

  await gotoHydrated(page, "/en/admin");
  const health = page.locator('[data-dashboard-module="payment-health"]');
  await expect(health.locator("h2")).toHaveText("Payment health");
  await expect(health.locator('[data-slot="dashboard-range-current"]')).toHaveText("Last 7 days");
  await expect(health.locator('[data-slot="payment-rate"]')).toHaveCount(2);

  expect((await request.get("/api/v1/admin/analytics/modules/order-pipeline")).status()).toBe(401);
  expect((await request.get("/api/v1/admin/analytics/modules/payment-health")).status()).toBe(401);
  await reviewsOnly.signIn(page);
  const status = (url: string) => page.evaluate(async (target) => (await fetch(target)).status, url);
  expect(await status("/api/v1/admin/analytics/modules/order-pipeline")).toBe(403);
  expect(await status("/api/v1/admin/analytics/modules/payment-health")).toBe(403);
});

test("Top perfumes, Customers, Cancellations and Reviews load in the default layout, and every new module answers by its own permission", async ({ page, request }) => {
  await all.signIn(page);
  await gotoHydrated(page, "/en/admin");
  for (const key of ["top-perfumes", "customers", "cancellations", "reviews"]) {
    const module = page.locator(`[data-dashboard-module="${key}"]`);
    await expect(module).toHaveAttribute("data-status", "ready");
    await expect(module.locator('[data-slot="dashboard-range-current"]')).toHaveText("Last 30 days");
  }
  await expect(page.locator('[data-dashboard-module="top-perfumes"], [data-dashboard-module="customers"]').first()).toBeVisible();
  for (const key of ["new-accounts", "wallet", "discounts-promotions"]) await expect(page.locator(`[data-dashboard-module="${key}"]`)).toHaveCount(0); // picker only

  const status = (url: string) => page.evaluate(async (target) => (await fetch(target)).status, url);
  const KEYS = ["top-perfumes", "customers", "new-accounts", "cancellations", "wallet", "discounts-promotions", "reviews"];
  for (const key of KEYS) {
    expect((await request.get(`/api/v1/admin/analytics/modules/${key}`)).status()).toBe(401);
    expect(await status(`/api/v1/admin/analytics/modules/${key}`)).toBe(200);
  }
  await ordersOnly.signIn(page);
  for (const key of KEYS) expect(await status(`/api/v1/admin/analytics/modules/${key}`)).toBe(["top-perfumes", "customers"].includes(key) ? 200 : 403);
});
