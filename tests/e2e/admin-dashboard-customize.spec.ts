import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Locator, Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated, settleAnimations } from "./support/page";
import { removeTestAccount, signInThroughApi } from "./support/profile-session";
import { expect, test } from "./support/test";

// Customize mode and the Chart style picker on the admin Dashboard (admin-dashboard spec "Customize mode", "Fill",
// "Chart style picker", "Dashboard layout storage"), through the real server: the Move menu as the keyboard path with its
// announcement and kept focus, resize, Fill, remove, Cancel and Save, Reset, a second device's stale save with Load
// latest, Choose modules (sample cards, add and remove, then Save and Cancel), leaving with an unsaved draft, the remove button on the end corner in both directions, the strict API, and axe
// in both locales and both colour schemes.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const SHOPPER_PHONE = "+989125550444";
let designer: AdminAccount;
let brandsOnly: AdminAccount;
let pool: pg.Pool;
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];

// This admin sees: Needs attention, Sales summary, Order pipeline, Payment health, Sales trend, Top perfumes, Customers, Reviews.
const DEFAULT_ORDER = ["needs-attention", "sales-summary", "order-pipeline", "payment-health", "sales-trend", "top-perfumes", "customers", "reviews"];

test.beforeAll(async () => {
  designer = await createAdminAccount("+989125550441", { permissions: ["view-orders", "moderate-reviews"] });
  brandsOnly = await createAdminAccount("+989125550442", { permissions: ["manage-brands"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
});
test.afterAll(async () => {
  await q("DELETE FROM admin_dashboard_preferences WHERE admin_user_id IN (SELECT id FROM users WHERE phone_e164 = ANY($1))", [["+989125550441", "+989125550442"]]).catch(() => undefined);
  await removeTestAccount(SHOPPER_PHONE);
  for (const account of [designer, brandsOnly]) await account?.cleanup();
  await pool?.end();
});
test.beforeEach(async () => {
  await q("DELETE FROM admin_dashboard_preferences WHERE admin_user_id IN (SELECT id FROM users WHERE phone_e164 = ANY($1))", [["+989125550441", "+989125550442"]]);
});

const order = (page: Page) => page.locator('[data-slot="dashboard-grid"] > li').evaluateAll((items) => items.map((li) => (li as HTMLElement).dataset.module));
const item = (page: Page, key: string) => page.locator(`[data-slot="dashboard-grid"] > [data-module="${key}"]`);
const customize = async (page: Page) => {
  await page.locator('[data-slot="dashboard-customize"]').click();
  await expect(page.locator('[data-slot="dashboard-edit-bar"]')).toBeVisible();
};
const saveRequests = (page: Page) => {
  const seen: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/v1/admin/account/dashboard/arrangement")) seen.push(req.method());
  });
  return seen;
};

test("Move menu by keyboard: Reviews moves earlier, the move is announced and focus stays on its Move button", async ({ page }) => {
  await designer.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await customize(page);
  const move = item(page, "reviews").locator('[data-slot="dashboard-move-trigger"]');
  await move.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Move earlier" })).toBeVisible();
  for (let i = 0; i < 4 && (await page.evaluate(() => document.activeElement?.textContent?.trim())) !== "Move earlier"; i++) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  expect(await order(page)).toEqual([...DEFAULT_ORDER.slice(0, 6), "reviews", "customers"]);
  await expect(page.locator('[data-slot="dashboard-announcement"]')).toHaveText("Reviews moved to position 7 of 8");
  await expect(move).toBeFocused();
});

test("Move menu in Persian announces in Persian digits and keeps focus", async ({ page }) => {
  await designer.signIn(page);
  await gotoHydrated(page, "/admin");
  await customize(page);
  const move = item(page, "reviews").locator('[data-slot="dashboard-move-trigger"]');
  await move.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem").nth(0).click(); // Move to start
  expect((await order(page))[1]).toBe("reviews");
  await expect(page.locator('[data-slot="dashboard-announcement"]')).toContainText("۲");
  await expect(page.locator('[data-slot="dashboard-announcement"]')).toContainText("۸");
  await expect(move).toBeFocused();
});

// Native drag and drop needs a few pointer moves between press and release for the browser to fire dragenter and dragover on the target.
async function dragGrip(page: Page, grip: Locator, target: Locator, offsetX: number, offsetY: number) {
  const from = (await grip.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 8, from.y + from.height / 2 + 8, { steps: 4 });
  await page.mouse.move(to.x + offsetX, to.y + offsetY, { steps: 12 });
  await page.mouse.move(to.x + offsetX + 2, to.y + offsetY + 1, { steps: 3 });
  await page.mouse.up();
}

for (const { locale, path, expected } of [
  // The left half of Order pipeline: before it in LTR, after it in RTL (reading order follows the direction).
  { locale: "en", path: "/en/admin", expected: ["needs-attention", "sales-summary", "reviews", "order-pipeline", "payment-health", "sales-trend", "top-perfumes", "customers"] },
  { locale: "fa", path: "/admin", expected: ["needs-attention", "sales-summary", "order-pipeline", "reviews", "payment-health", "sales-trend", "top-perfumes", "customers"] },
]) {
  test(`dragging by the grip in a mixed-width grid · ${locale}: the left half of a module places it before (en) or after (fa), is announced, and Needs attention stays first`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 2600 }); // the whole grid is on screen, so the pointer can reach every module
    await designer.signIn(page);
    await gotoHydrated(page, path);
    await customize(page);
    await expect(item(page, "needs-attention").locator('[data-slot="dashboard-grip"]')).toHaveCount(0);
    const grip = item(page, "reviews").locator('[data-slot="dashboard-grip"]');
    await expect(grip).toHaveAccessibleName(locale === "en" ? "Drag Reviews to a new place" : /کشیدن/);
    await dragGrip(page, grip, item(page, "order-pipeline"), 12, 40);
    await expect.poll(() => order(page)).toEqual(expected);
    await expect(page.locator('body > div[role="status"]')).toContainText(locale === "en" ? /Reviews moved to position \d of 8/ : /۸/);
    // Dropping a module on the right of Needs attention's neighbour cannot push anything before Needs attention.
    await dragGrip(page, item(page, "customers").locator('[data-slot="dashboard-grip"]'), item(page, "needs-attention"), 12, 20);
    expect((await order(page))[0]).toBe("needs-attention");
  });
}

test("resize and Fill: a module offers its own sizes, and Fill gives a row's gap to its Fill module on desktop and tablet, not on phones", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await designer.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await customize(page);
  const widthOf = (key: string) => item(page, key).evaluate((li) => li.getBoundingClientRect().width);
  const gridWidth = () => page.locator('[data-slot="dashboard-grid"]').evaluate((ul) => ul.getBoundingClientRect().width);

  // Sales trend offers half and full only.
  await item(page, "sales-trend").locator('[data-slot="dashboard-size-trigger"]').click();
  await expect(page.getByRole("menuitemradio")).toHaveText(["Half", "Full width"]);
  await page.getByRole("menuitemradio", { name: "Half" }).click();
  await expect(item(page, "sales-trend")).toHaveAttribute("data-width", "half");
  await expect(item(page, "sales-trend").locator('[data-slot="dashboard-size-trigger"]')).toContainText("Half");

  // Reviews as a third beside Customers (½) leaves one desktop column: without Fill it is a third of the grid, with Fill a half.
  await item(page, "reviews").locator('[data-slot="dashboard-size-trigger"]').click();
  await page.getByRole("menuitemradio", { name: "One third" }).click();
  expect(Math.abs((await widthOf("reviews")) - (await gridWidth()) / 3)).toBeLessThan(12);
  await item(page, "reviews").getByRole("switch").click();
  await expect(item(page, "reviews")).toHaveAttribute("data-fill", "true");
  expect(Math.abs((await widthOf("reviews")) - (await gridWidth()) / 2)).toBeLessThan(12);

  // Tablet: two columns. Payment health (⅓) starts a row alone after Sales summary and Order pipeline, so Fill grows it to the row.
  await page.setViewportSize({ width: 800, height: 900 });
  await item(page, "sales-trend").locator('[data-slot="dashboard-size-trigger"]').click();
  await page.getByRole("menuitemradio", { name: "Full width" }).click(); // a half would share Payment health's row
  expect(Math.abs((await widthOf("payment-health")) - (await gridWidth()) / 2)).toBeLessThan(12);
  await item(page, "payment-health").getByRole("switch").click();
  await expect(item(page, "payment-health")).toHaveAttribute("data-fill", "true");
  await expect.poll(async () => Math.abs((await widthOf("payment-health")) - (await gridWidth()))).toBeLessThan(2);

  // Phones: one column; Fill changes nothing and nothing overflows.
  await page.setViewportSize({ width: 390, height: 844 });
  expect(Math.abs((await widthOf("payment-health")) - (await gridWidth()))).toBeLessThan(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("the remove button overhangs the module's top end corner: right in en, left in fa; Needs attention has a lock instead", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await designer.signIn(page);
  for (const [path, side] of [["/en/admin", "right"], ["/admin", "left"]] as const) {
    await gotoHydrated(page, path);
    await customize(page);
    const reviews = item(page, "reviews");
    const li = (await reviews.boundingBox())!;
    const remove = (await reviews.locator('[data-slot="dashboard-remove"]').boundingBox())!;
    const center = remove.x + remove.width / 2;
    if (side === "right") expect(center).toBeGreaterThan(li.x + li.width - 12);
    else expect(center).toBeLessThan(li.x + 12);
    expect(remove.y + remove.height / 2).toBeLessThan(li.y + 12); // on the top edge
    await expect(item(page, "needs-attention").locator('[data-slot="dashboard-lock"]')).toBeVisible();
    await expect(item(page, "needs-attention").locator('[data-slot="dashboard-remove"]')).toHaveCount(0);
    await expect(item(page, "needs-attention").locator('[data-slot="dashboard-move-trigger"]')).toHaveCount(0);
  }
});

test("Cancel discards the draft and sends nothing; Save stores it, it survives a reload, and the row is created with isDefault false", async ({ page }) => {
  const seen = saveRequests(page);
  await designer.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await customize(page);
  await item(page, "customers").locator('[data-slot="dashboard-remove"]').click();
  await expect(item(page, "customers")).toHaveCount(0);
  await page.locator('[data-slot="dashboard-cancel"]').click();
  await expect(page.locator('[data-slot="dashboard-edit-bar"]')).toHaveCount(0);
  expect(await order(page)).toEqual(DEFAULT_ORDER);
  expect(seen).toEqual([]);

  await customize(page);
  await item(page, "customers").locator('[data-slot="dashboard-remove"]').click();
  await item(page, "reviews").locator('[data-slot="dashboard-move-trigger"]').click();
  await page.getByRole("menuitem", { name: "Move to start" }).click();
  const saved = page.waitForResponse((res) => res.url().endsWith("/api/v1/admin/account/dashboard/arrangement") && res.request().method() === "PUT");
  await page.locator('[data-slot="dashboard-save"]').click();
  expect((await saved).status()).toBe(200);
  await expect(page.locator('[data-slot="dashboard-edit-bar"]')).toHaveCount(0);
  const expected = ["needs-attention", "reviews", "sales-summary", "order-pipeline", "payment-health", "sales-trend", "top-perfumes"];
  expect(await order(page)).toEqual(expected);
  await gotoHydrated(page, "/en/admin");
  expect(await order(page)).toEqual(expected);
  const stored = await q("SELECT arrangement, arrangement_updated_at FROM admin_dashboard_preferences WHERE admin_user_id = (SELECT id FROM users WHERE phone_e164 = '+989125550441')");
  expect(stored).toHaveLength(1);
  expect((stored[0]!.arrangement as { version: number; modules: unknown[] }).modules).toHaveLength(7);
  expect(stored[0]!.arrangement_updated_at).not.toBeNull();
  expect(await page.evaluate(async () => (await fetch("/api/v1/admin/account/dashboard")).json())).toMatchObject({ isDefault: false });
});

test("Reset to default asks first and changes the draft only; an unchanged Reset saves as DELETE and keeps the range and the Chart style", async ({ page }) => {
  await designer.signIn(page);
  await gotoHydrated(page, "/en/admin");
  // A saved custom layout, a chosen range and a chosen style.
  await page.locator('[data-slot="chart-style-trigger"]').click();
  await page.getByRole("menuitemradio", { name: "Glow" }).click();
  await expect(page.locator('[data-slot="dashboard-grid"]')).toHaveAttribute("data-chart-style", "glow");
  await item(page, "sales-summary").locator('[data-slot="dashboard-range-trigger"]').click();
  await page.getByRole("menuitemradio", { name: "Yesterday" }).click();
  await expect(item(page, "sales-summary").locator('[data-slot="dashboard-range-current"]')).toHaveText("Yesterday");
  await customize(page);
  await item(page, "reviews").locator('[data-slot="dashboard-remove"]').click();
  await page.locator('[data-slot="dashboard-save"]').click();
  await expect(page.locator('[data-slot="dashboard-edit-bar"]')).toHaveCount(0);

  const seen = saveRequests(page);
  await customize(page);
  await page.locator('[data-slot="dashboard-reset"]').click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  expect(await order(page)).not.toContain("reviews");
  expect(seen).toEqual([]);
  await page.locator('[data-slot="dashboard-reset"]').click();
  await page.locator('[data-slot="dashboard-reset-confirm"]').click();
  expect(await order(page)).toEqual(DEFAULT_ORDER);
  expect(seen).toEqual([]); // the draft only
  const deleted = page.waitForResponse((res) => res.url().includes("/api/v1/admin/account/dashboard/arrangement") && res.request().method() === "DELETE");
  await page.locator('[data-slot="dashboard-save"]').click();
  expect((await deleted).status()).toBe(200);

  await gotoHydrated(page, "/en/admin");
  expect(await order(page)).toEqual(DEFAULT_ORDER);
  const row = (await q("SELECT arrangement, chart_style, ranges FROM admin_dashboard_preferences WHERE admin_user_id = (SELECT id FROM users WHERE phone_e164 = '+989125550441')"))[0]!;
  expect(row.arrangement).toBeNull();
  expect(row.chart_style).toBe("glow");
  expect((row.ranges as Record<string, string>)["sales-summary"]).toBe("yesterday");
  await expect(item(page, "sales-summary").locator('[data-slot="dashboard-range-current"]')).toHaveText("Yesterday");
});

test("a save from a second device answers 409; the first device says so and Load latest shows what the other saved", async ({ page, browser }) => {
  await designer.signIn(page);
  await gotoHydrated(page, "/en/admin");
  const laptop = page;
  await customize(laptop);

  const phoneContext = await browser.newContext();
  const phone = await phoneContext.newPage();
  await designer.signIn(phone);
  await gotoHydrated(phone, "/en/admin");
  await customize(phone);
  await item(phone, "top-perfumes").locator('[data-slot="dashboard-remove"]').click();
  await phone.locator('[data-slot="dashboard-save"]').click();
  await expect(phone.locator('[data-slot="dashboard-edit-bar"]')).toHaveCount(0);
  await phoneContext.close();

  await item(laptop, "customers").locator('[data-slot="dashboard-remove"]').click();
  await laptop.locator('[data-slot="dashboard-save"]').click();
  await expect(laptop.locator('[data-slot="dashboard-stale"]')).toContainText("Your Dashboard was changed on another device");
  await expect(laptop.locator('[data-slot="dashboard-edit-bar"]')).toBeVisible(); // stays in Customize
  await laptop.locator('[data-slot="dashboard-load-latest"]').click();
  await expect(laptop.locator('[data-slot="dashboard-edit-bar"]')).toHaveCount(0);
  expect(await order(laptop)).toEqual(DEFAULT_ORDER.filter((key) => key !== "top-perfumes"));
});

test("leaving with a clean draft goes straight on", async ({ page }) => {
  await designer.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await customize(page);
  await page.getByRole("link", { name: "Orders" }).first().click();
  await expect(page).toHaveURL(/\/en\/admin\/orders/);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
});

test("leaving with an unsaved draft asks first: Keep editing stays, Leave goes on", async ({ page }) => {
  await designer.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await customize(page);
  await item(page, "customers").locator('[data-slot="dashboard-remove"]').click();
  await page.getByRole("link", { name: "Orders" }).first().click();
  await expect(page.getByRole("alertdialog")).toContainText("Leave without saving?");
  await page.locator('[data-slot="dashboard-leave-stay"]').click();
  await expect(page).toHaveURL(/\/en\/admin$/);
  expect(await order(page)).not.toContain("customers");
  await page.getByRole("link", { name: "Orders" }).first().click();
  await page.locator('[data-slot="dashboard-leave-confirm"]').click();
  await expect(page).toHaveURL(/\/en\/admin\/orders/);
});

test("Chart style: the menu offers Soft, Glow and Pro with previews, saves at once outside Customize, survives a reload, and is hidden when the role has no modules", async ({ page }) => {
  await designer.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expect(page.locator('[data-slot="dashboard-grid"]')).toHaveAttribute("data-chart-style", "soft");
  await page.locator('[data-slot="chart-style-trigger"]').click();
  await expect(page.getByRole("menuitemradio")).toHaveText(["Soft", "Glow", "Pro"]);
  await expect(page.locator('[data-slot="chart-style-menu"] [data-slot="chart-style-thumbnail"]')).toHaveCount(3);
  await expect(page.getByRole("menuitemradio", { name: "Soft" })).toHaveAttribute("aria-checked", "true");
  const saved = page.waitForResponse((res) => res.url().endsWith("/api/v1/admin/account/dashboard/chart-style") && res.request().method() === "PUT");
  await page.getByRole("menuitemradio", { name: "Glow" }).click();
  expect((await saved).status()).toBe(200);
  await expect(page.locator('[data-slot="dashboard-grid"]')).toHaveAttribute("data-chart-style", "glow");
  await gotoHydrated(page, "/en/admin");
  await expect(page.locator('[data-slot="dashboard-grid"]')).toHaveAttribute("data-chart-style", "glow");
  expect((await q("SELECT arrangement FROM admin_dashboard_preferences WHERE admin_user_id = (SELECT id FROM users WHERE phone_e164 = '+989125550441')"))[0]!.arrangement).toBeNull();

  await brandsOnly.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expect(page.locator('[data-slot="dashboard-no-modules"]')).toBeVisible();
  await expect(page.locator('[data-slot="chart-style-trigger"]')).toHaveCount(0);
  await expect(page.locator('[data-slot="dashboard-customize"]')).toHaveCount(0);
});

test("the layout API is strict: 422 for every invalid case, 409 when stale, hidden modules kept, and guests and shoppers are refused", async ({ page, request, browser }) => {
  const url = "/api/v1/admin/account/dashboard/arrangement";
  const headers = { origin: process.env.PLAYWRIGHT_BASE_URL! }; // the same-origin guard of state-changing calls
  expect((await request.put(url, { headers, data: { modules: [], expectedUpdatedAt: null } })).status()).toBe(401);
  expect((await request.put("/api/v1/admin/account/dashboard/chart-style", { headers, data: { chartStyle: "glow" } })).status()).toBe(401);
  const shopper = await browser.newContext();
  const shopperPage = await shopper.newPage();
  await shopperPage.goto("/api/health/live");
  await signInThroughApi(shopperPage, SHOPPER_PHONE);
  expect((await shopperPage.request.put(url, { headers, data: { modules: [], expectedUpdatedAt: null } })).status()).toBe(403);
  expect((await shopperPage.request.put("/api/v1/admin/account/dashboard/chart-style", { headers, data: { chartStyle: "glow" } })).status()).toBe(403);
  await shopper.close();

  await designer.signIn(page);
  await page.goto("/api/health/live");
  const call = (method: string, body?: unknown, target = url) =>
    page.evaluate(
      async ([path, verb, payload]) => {
        const res = await fetch(path as string, { method: verb as string, headers: { "content-type": "application/json" }, body: payload === undefined ? undefined : JSON.stringify(payload) });
        return { status: res.status, code: ((await res.json().catch(() => ({}))) as { data?: { code?: string } }).data?.code ?? null };
      },
      [target, method, body] as const,
    );
  const entry = (key: string, width = "half", fill = false) => ({ key, width, fill });
  const attention = entry("needs-attention", "full");
  for (const modules of [
    [attention, entry("nope")],
    [attention, entry("reviews"), entry("reviews")],
    [attention, entry("sales-trend", "third")],
    [entry("reviews")],
    [entry("reviews"), attention],
    Array.from({ length: 13 }, () => attention),
    [attention, { ...entry("reviews"), range: "today" }],
  ]) expect(await call("PUT", { modules, expectedUpdatedAt: null })).toEqual({ status: 422, code: "invalid_layout" });
  expect(await call("PUT", { modules: [attention], expectedUpdatedAt: "yesterday" })).toEqual({ status: 422, code: "invalid_layout" });
  expect(await call("PUT", { modules: [attention, entry("wallet", "third")], expectedUpdatedAt: null })).toMatchObject({ status: 200 }); // just-removed permission: kept hidden, not rejected
  expect(await call("PUT", { modules: [attention], expectedUpdatedAt: null })).toEqual({ status: 409, code: "stale_layout" });
  expect(await call("DELETE", undefined, `${url}?expectedUpdatedAt=2020-01-01T00:00:00.000Z`)).toEqual({ status: 409, code: "stale_layout" });
  expect(await call("PUT", { chartStyle: "neon" }, "/api/v1/admin/account/dashboard/chart-style")).toEqual({ status: 422, code: "invalid_chart_style" });
  const stored = (await q("SELECT arrangement FROM admin_dashboard_preferences WHERE admin_user_id = (SELECT id FROM users WHERE phone_e164 = '+989125550441')"))[0]!.arrangement as { modules: Array<{ key: string }> };
  expect(stored.modules.map((m) => m.key)).toEqual(["needs-attention", "wallet"]);
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`${locale} · ${scheme}: the Dashboard in Customize mode with the Glow style passes axe`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: 1440, height: 900 });
      await designer.signIn(page);
      await gotoHydrated(page, locale === "en" ? "/en/admin" : "/admin");
      await page.locator('[data-slot="chart-style-trigger"]').click();
      await page.getByRole("menuitemradio").nth(1).click();
      await expect(page.locator('[data-slot="dashboard-grid"]')).toHaveAttribute("data-chart-style", "glow");
      await customize(page);
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
      await page.waitForTimeout(900);
      await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"));
      await settleAnimations(page);
      const results = await new AxeBuilder({ page }).exclude("[data-slot='breadcrumb-item']").analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });
  }
}

const chooseDialog = (page: Page) => page.locator('[data-slot="dashboard-choose-dialog"]');
const openChoose = async (page: Page) => {
  await page.locator('[data-slot="dashboard-choose-modules"]').click();
  await expect(chooseDialog(page)).toBeVisible();
};
const tick = (page: Page, key: string) => chooseDialog(page).locator(`[data-slot="dashboard-choose-card"][data-module="${key}"] [data-slot="dashboard-choose-checkbox"]`);

test("Choose modules: one sample card per module, Needs attention locked, add at the end and remove, then Save stores it", async ({ page }) => {
  const seen = saveRequests(page);
  await designer.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await customize(page);
  await openChoose(page);
  const dialog = chooseDialog(page);
  await expect(dialog.locator('[data-slot="dashboard-choose-card"]')).toHaveCount(DEFAULT_ORDER.length);
  await expect(dialog.locator('[data-slot="dashboard-choose-sample"]')).toHaveText(Array(DEFAULT_ORDER.length).fill("Sample"));
  await expect(dialog.locator('[data-slot="dashboard-choose-count"]')).toHaveText("8 of 8 modules chosen");
  await expect(tick(page, "needs-attention")).toBeDisabled();
  await expect(dialog.locator('[data-slot="dashboard-choose-locked"]')).toHaveText("Always shown");
  expect(await dialog.locator("a").count()).toBe(0); // samples are never links, and show no shop data

  await tick(page, "customers").click();
  await tick(page, "reviews").click();
  await expect(dialog.locator('[data-slot="dashboard-choose-count"]')).toHaveText("6 of 8 modules chosen");
  await tick(page, "customers").click(); // ticked again: added at the end
  await expect(dialog.locator('[data-slot="dashboard-choose-count"]')).toHaveText("7 of 8 modules chosen");
  await dialog.locator('[data-slot="dashboard-choose-done"]').click();
  await expect(dialog).toHaveCount(0);
  expect(await order(page)).toEqual([...DEFAULT_ORDER.slice(0, 6), "customers"]);
  expect(seen).toEqual([]);

  const saved = page.waitForResponse((res) => res.url().endsWith("/api/v1/admin/account/dashboard/arrangement") && res.request().method() === "PUT");
  await page.locator('[data-slot="dashboard-save"]').click();
  expect((await saved).status()).toBe(200);
  const stored = (await q("SELECT arrangement FROM admin_dashboard_preferences WHERE admin_user_id = (SELECT id FROM users WHERE phone_e164 = '+989125550441')"))[0]!.arrangement as { modules: Array<{ key: string; width: string; fill: boolean }> };
  expect(stored.modules.at(-1)).toEqual({ key: "customers", width: "half", fill: false }); // the default width, Fill off
  await gotoHydrated(page, "/en/admin");
  expect(await order(page)).toEqual([...DEFAULT_ORDER.slice(0, 6), "customers"]);
});

test("Choose modules: Cancel discards the additions and removals and sends nothing", async ({ page }) => {
  const seen = saveRequests(page);
  await designer.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await customize(page);
  await openChoose(page);
  await tick(page, "top-perfumes").click();
  await chooseDialog(page).locator('[data-slot="dashboard-choose-done"]').click();
  expect(await order(page)).not.toContain("top-perfumes");
  await page.locator('[data-slot="dashboard-cancel"]').click();
  expect(await order(page)).toEqual(DEFAULT_ORDER);
  expect(seen).toEqual([]);
});

for (const [locale, path] of [["en", "/en/admin"], ["fa", "/admin"]] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`Choose modules · ${locale} · ${scheme}: the samples follow the Chart style and pass axe`, async ({ page }, info) => {
      await page.emulateMedia({ colorScheme: scheme });
      await q("INSERT INTO admin_dashboard_preferences (admin_user_id, chart_style) SELECT id, 'pro' FROM users WHERE phone_e164 = '+989125550441'");
      await designer.signIn(page);
      await gotoHydrated(page, path);
      await customize(page);
      await openChoose(page);
      await settleAnimations(page);
      const dialog = chooseDialog(page);
      await expect(dialog.locator('[data-slot="module-sample"]').first()).toHaveAttribute("data-chart-style", "pro");
      await expect(dialog.locator('[data-slot="module-sample"][data-sample-kind="pipeline"] [data-slot="micro-bar"]').first()).toBeVisible();
      await info.attach(`choose-modules-${locale}-${scheme}.png`, { body: await dialog.screenshot(), contentType: "image/png" });
      const results = await new AxeBuilder({ page }).include('[data-slot="dashboard-choose-dialog"]').analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });
  }
}
