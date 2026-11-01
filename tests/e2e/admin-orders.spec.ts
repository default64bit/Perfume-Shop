import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { removeTestAccount, signInThroughApi } from "./support/profile-session";
import { expect, test } from "./support/test";
import { createOrderFactory } from "../fixtures/order-factory";

// The admin Orders list through the real server (admin-orders spec "Orders list", "Status badges"; matrix
// A1 to A5 and A15): tabs and their counts, columns, search, filters and paging in the URL, the states, the
// nav badge, the guards, and axe in both locales, both colour schemes and two screen sizes. Orders are
// created for the run (every one carries the run's tag in the purchaser name) and removed after.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `e2eord${Date.now().toString(36)}`;
const SHOPPER_PHONE = "+989125550261";
let admin: AdminAccount;
let keyless: AdminAccount;
let ordersOnly: AdminAccount;
let pool: pg.Pool;
let original: Record<string, unknown> | undefined;
const created = { orders: [] as string[], users: [] as string[] };
const ids: Record<string, string> = {};
const numbers: Record<string, number> = {};

const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];

test.beforeAll(async () => {
  admin = await createAdminAccount("+989125550251");
  keyless = await createAdminAccount("+989125550252", { permissions: ["moderate-reviews"] });
  ordersOnly = await createAdminAccount("+989125550253", { permissions: ["view-orders"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  original = (await q("SELECT delivery_fee_toman, free_delivery_threshold_toman, gift_wrap_fee_toman FROM shop_settings WHERE id = 1"))[0];
  await q("UPDATE shop_settings SET delivery_fee_toman = COALESCE(delivery_fee_toman, 50000), free_delivery_threshold_toman = COALESCE(free_delivery_threshold_toman, 1000000) WHERE id = 1");

  const f = createOrderFactory(q as never);
  const base = Date.now();
  const at = (minutesAgo: number) => new Date(base - minutesAgo * 60_000);
  const buyer = await f.user();
  const disabledBuyer = await f.user();
  await q("UPDATE users SET status = 'disabled' WHERE id = $1", [disabledBuyer]);
  created.users.push(buyer, disabledBuyer);
  const make = async (key: string, name: string, options: Parameters<typeof f.order>[0]) => {
    const order = await f.order(options);
    created.orders.push(order.id);
    ids[key] = order.id;
    numbers[key] = order.orderNumber;
    await q("UPDATE orders SET purchaser_given_name = $2, purchaser_family_name = $3 WHERE id = $1", [order.id, `${TAG}`, name]);
    return order;
  };
  const oldPaid = await make("oldPaid", "Alpha", { userId: buyer, state: "paid", createdAt: at(300), lines: [{ quantity: 2, unitPriceToman: 150_000 }, { quantity: 1, unitPriceToman: 90_000 }] });
  await q("UPDATE orders SET purchaser_phone_snapshot = '+989121234567' WHERE id = $1", [oldPaid.id]);
  const gift = await make("giftPaid", "Beta", { userId: disabledBuyer, state: "paid", createdAt: at(200) });
  await q("UPDATE orders SET gift_wrap_selected = true, gift_wrap_fee_toman = 30, payable_total_toman = payable_total_toman + 30, recipient_phone = '+989129876543', recipient_given_name = 'Mina', recipient_family_name = 'كريمي' WHERE id = $1", [gift.id]);
  await make("refundPending", "Gamma", { userId: buyer, state: "cancelled", paidAt: at(150), createdAt: at(250) });
  await make("shipped", "Delta", { userId: buyer, state: "shipped", createdAt: at(100) });
  await make("pending", "Epsilon", { userId: buyer, state: "pending_payment", createdAt: at(50) });
  await make("expired", "Zeta", { userId: buyer, state: "expired", createdAt: at(40) });
  const requested = await make("requested", "Eta", { userId: buyer, state: "processing", createdAt: at(30) });
  await f.cancellationRequest({ orderId: requested.id, status: "pending" });
  const corrected = await make("corrected", "Theta", { userId: buyer, state: "paid", createdAt: at(20) });
  await q("INSERT INTO order_delivery_corrections (order_id, corrected_by, reason, delivery_province, delivery_city, delivery_postal_code, delivery_address_text, recipient_phone) VALUES ($1,$2,'typo','tehran','C','1234567890','a','+989120000009')", [corrected.id, buyer]);
  // Enough paid orders for a second page of the tag's list.
  for (let n = 0; n < 22; n += 1) await make(`filler${n}`, `Filler${String(n).padStart(2, "0")}`, { userId: buyer, state: "expired", createdAt: at(1000 + n) });
});

test.afterAll(async () => {
  await q("UPDATE shop_settings SET delivery_fee_toman = $1, free_delivery_threshold_toman = $2, gift_wrap_fee_toman = $3 WHERE id = 1", [original?.delivery_fee_toman ?? null, original?.free_delivery_threshold_toman ?? null, original?.gift_wrap_fee_toman ?? null]).catch(() => undefined);
  for (const sql of [
    "DELETE FROM order_cancellation_requests WHERE order_id = ANY($1)",
    "DELETE FROM order_delivery_corrections WHERE order_id = ANY($1)",
    "DELETE FROM order_items WHERE order_id = ANY($1)",
    "DELETE FROM orders WHERE id = ANY($1)",
  ]) await q(sql, [created.orders]).catch(() => undefined);
  await q("DELETE FROM users WHERE id = ANY($1)", [created.users]).catch(() => undefined);
  // The factory's per-line catalog rows (never referenced by anything else once the orders are gone).
  await q("DELETE FROM perfumes WHERE name_en = 'Factory perfume' AND id NOT IN (SELECT perfume_id FROM order_items)").catch(() => undefined);
  await q("DELETE FROM brands WHERE name_en LIKE 'Factory brand %' AND id NOT IN (SELECT brand_id FROM perfumes)").catch(() => undefined);
  await q("DELETE FROM media_objects WHERE object_key LIKE 'order-factory/%' AND id NOT IN (SELECT image_media_object_id FROM order_items)").catch(() => undefined);
  await pool?.end();
  await removeTestAccount(SHOPPER_PHONE);
  await admin?.cleanup();
  await keyless?.cleanup();
  await ordersOnly?.cleanup();
});

const rows = (page: Page) => page.locator("tbody tr");
const own = (path = "") => `/en/admin/orders?q=${TAG}${path}`;
const digitsOf = (text: string) => Number(text.replace(/\D/g, ""));

test("Needs action is the default tab: paid and refund-pending orders, oldest first, with its count", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, own());
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Orders");
  await expect(page.getByRole("tab", { selected: true })).toContainText("Needs action");
  await expect(page.getByRole("tab", { name: /^Needs action \(\d+\)$/ })).toBeVisible();
  await expect(rows(page)).toHaveCount(4);
  const order = [ids.oldPaid, ids.refundPending, ids.giftPaid, ids.corrected];
  for (const [index, id] of order.entries()) await expect(rows(page).nth(index).locator(`[data-order-link="${id}"]`)).toBeVisible();
  await expect(page.getByRole("columnheader")).toHaveText(["Order", "Placed", "Customer", "Items", "Total", "Payment", "State", "Flags"]);
});

test("a row shows the order, the customer snapshot, items, total, payment, state badge and flags", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, own());
  const gift = rows(page).filter({ has: page.locator(`[data-order-link="${ids.giftPaid}"]`) });
  await expect(gift.locator(`a[data-order-link]`)).toHaveAttribute("href", `/en/admin/orders/${ids.giftPaid}`);
  await expect(gift).toContainText(`${TAG} Beta`);
  await expect(gift).toContainText("Disabled");
  await expect(gift.locator("[dir=ltr]").first()).toContainText(/^09\d{2} \d{3} \d{4}$/);
  await expect(gift.locator("[data-slot='order-state-badge']")).toHaveAttribute("data-state", "paid");
  await expect(gift.locator("[data-slot='order-state-badge']")).toContainText("Paid");
  await expect(gift.locator("[data-flag='gift-wrap']")).toHaveText("Gift wrap");
  const old = rows(page).filter({ has: page.locator(`[data-order-link="${ids.oldPaid}"]`) });
  await expect(old).toContainText("3"); // items: 2 + 1
  await expect(old.getByText(/Toman$/)).toBeVisible();
  await expect(old).toContainText("—"); // unpaid payment mix (the factory's order has no payment records)
  const refund = rows(page).filter({ has: page.locator(`[data-order-link="${ids.refundPending}"]`) });
  await expect(refund.locator("[data-slot='order-state-badge']")).toHaveAttribute("data-state", "cancelled");
  await expect(refund.locator("[data-flag='refund-pending']")).toHaveText("Refund pending");
  const corrected = rows(page).filter({ has: page.locator(`[data-order-link="${ids.corrected}"]`) });
  await expect(corrected.locator("[data-flag='delivery-corrected']")).toHaveText("Delivery corrected");
});

test("All is newest first with the State select, and the Needs action tab hides the select", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, own());
  await expect(page.getByRole("combobox", { name: "State" })).toHaveCount(0);
  await page.getByRole("tab", { name: "All" }).click();
  await expect(page).toHaveURL(/tab=all/);
  await expect(rows(page)).toHaveCount(20);
  await expect(rows(page).first().locator(`[data-order-link="${ids.corrected}"]`)).toBeVisible();
  await page.getByRole("combobox", { name: "State" }).click();
  await page.getByRole("option", { name: "Shipped" }).click();
  await expect(page).toHaveURL(/state=shipped/);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first().locator("[data-slot='order-state-badge']")).toHaveAttribute("data-state", "shipped");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).not.toHaveURL(/state=/);
  await expect(page).toHaveURL(/tab=all/);
});

test("the one search box finds an order by phone, number or name, and each change replaces the history entry", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/orders?tab=all");
  const box = page.getByRole("searchbox", { name: "Search orders" });
  const before = await page.evaluate(() => history.length);
  await box.fill("۰۹۱۲۱۲۳۴۵۶۷");
  await expect(page).toHaveURL(/q=/);
  await expect(rows(page).first().locator(`[data-order-link="${ids.oldPaid}"]`)).toBeVisible();
  await box.fill("09129876543"); // the recipient's phone
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first().locator(`[data-order-link="${ids.giftPaid}"]`)).toBeVisible();
  await box.fill(String(numbers.shipped));
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first().locator(`[data-order-link="${ids.shipped}"]`)).toBeVisible();
  await box.fill("كريمي"); // Arabic Kaf and Yeh match the stored Persian forms, on the recipient's name
  await expect(rows(page).first().locator(`[data-order-link="${ids.giftPaid}"]`)).toBeVisible();
  await box.fill(`${TAG} epsilon`);
  await expect(rows(page)).toHaveCount(1);
  expect(await page.evaluate(() => history.length)).toBe(before);
  await box.fill("zzz-nobody");
  await expect(page.getByText("No orders match")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await expect(box).toHaveValue("");
});

test("the Flag and Placed between filters narrow the list from the URL, and invalid values are dropped", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, own("&tab=all&flag=cancellation-requested"));
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first().locator("[data-flag='cancellation-requested']")).toHaveText("Cancellation requested");
  await expect(page.getByRole("combobox", { name: "Flag" })).toContainText("Cancellation requested");
  await gotoHydrated(page, own("&tab=all&flag=refund-pending"));
  await expect(rows(page)).toHaveCount(1);
  await gotoHydrated(page, own("&tab=all&flag=gift-wrap"));
  await expect(rows(page)).toHaveCount(1);
  const today = new Date().toISOString().slice(0, 10);
  await gotoHydrated(page, own(`&tab=all&from=${today}&to=${today}&flag=gift-wrap`));
  await expect(rows(page)).toHaveCount(1);
  await gotoHydrated(page, own("&tab=all&from=2000-01-01&to=2000-01-02"));
  await expect(page.getByText("No orders match")).toBeVisible();
  await gotoHydrated(page, own("&tab=bogus&flag=nope&from=2026-02-30&page=-4"));
  await expect(page.getByRole("tab", { selected: true })).toContainText("Needs action");
  await expect(rows(page)).toHaveCount(4);
});

test("Previous and Next page through the tag's 30 orders, 20 at a time, with the page in the URL", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, own("&tab=all"));
  await expect(rows(page)).toHaveCount(20);
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(rows(page)).toHaveCount(10);
  await page.getByRole("button", { name: "Previous" }).click();
  await expect(rows(page)).toHaveCount(20);
  // A page past the end moves to the last page.
  await gotoHydrated(page, own("&tab=all&page=9"));
  await expect(page).toHaveURL(/page=2/);
  await expect(rows(page)).toHaveCount(10);
});

test("the nav badge equals the Needs action count, and an overdue pending order is left alone (A5)", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/orders");
  const tab = page.getByRole("tab", { name: /^Needs action \(\d+\)$/ });
  await expect(tab).toBeVisible();
  const count = digitsOf((await tab.textContent())!);
  const badge = page.locator('[data-slot="admin-nav-count"]').first();
  await expect(badge).toBeVisible();
  const shown = (await badge.textContent())!.trim();
  expect(shown === "99+" ? count > 99 : Number(shown) === count).toBe(true);
  await q("UPDATE orders SET created_at = now() - interval '5 hours' WHERE id = $1", [ids.pending]);
  await gotoHydrated(page, own("&tab=all&state=pending_payment"));
  await expect(rows(page).first().locator("[data-slot='order-state-badge']")).toHaveAttribute("data-state", "pending_payment");
  expect((await q("SELECT state FROM orders WHERE id = $1", [ids.pending]))[0]!.state).toBe("pending_payment");
});

test("the states: loading error with Retry, nothing needs action, no orders yet", async ({ page }) => {
  await admin.signIn(page);
  const empty = { items: [], total: 0, page: 1, pageSize: 20, needsActionCount: 0 };
  await page.route("**/api/v1/admin/orders?*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(empty) }));
  await gotoHydrated(page, "/en/admin/orders");
  await expect(page.getByText("Nothing needs action")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Needs action (0)" })).toBeVisible();
  await gotoHydrated(page, "/en/admin/orders?tab=all");
  await expect(page.getByText("No orders yet")).toBeVisible();
  await page.unroute("**/api/v1/admin/orders?*");
  let fail = true;
  await page.route("**/api/v1/admin/orders?*", (route) => (fail ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ data: { code: "internal_error" } }) }) : route.continue()));
  await gotoHydrated(page, own());
  await expect(page.getByText("Orders could not be loaded.")).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(rows(page)).toHaveCount(4);
});

test("the checkout-closed alert shows while delivery is unconfigured, with a link to Shop settings", async ({ page }) => {
  await q("UPDATE shop_settings SET delivery_fee_toman = NULL, free_delivery_threshold_toman = NULL WHERE id = 1");
  try {
    await admin.signIn(page);
    await gotoHydrated(page, own());
    const alert = page.locator("[data-slot='checkout-closed-alert']");
    await expect(alert).toContainText("Checkout is closed until the delivery fee and free-delivery threshold are set");
    await expect(alert.getByRole("link")).toHaveAttribute("href", "/en/admin/shop-settings");
  } finally {
    await q("UPDATE shop_settings SET delivery_fee_toman = $1, free_delivery_threshold_toman = $2 WHERE id = 1", [original?.delivery_fee_toman ?? 50000, original?.free_delivery_threshold_toman ?? 1000000]);
  }
});

test("the guards: a guest is 401, a shopper and an admin without view-orders are 403, an admin with it is 200 and no-store (A15)", async ({ page, request, browser }) => {
  expect((await request.get("/api/v1/admin/orders")).status()).toBe(401);
  const shopper = await browser.newContext();
  const shopperPage = await shopper.newPage();
  await shopperPage.goto("/api/health/live");
  await signInThroughApi(shopperPage, SHOPPER_PHONE);
  expect((await shopperPage.request.get("/api/v1/admin/orders")).status()).toBe(403);
  await shopper.close();
  await keyless.signIn(page);
  expect((await page.goto("/en/admin/orders"))?.status()).toBe(404);
  expect(await page.evaluate(async () => (await fetch("/api/v1/admin/orders")).status)).toBe(403);
  await ordersOnly.signIn(page);
  const response = await page.evaluate(async () => {
    const res = await fetch("/api/v1/admin/orders?tab=all");
    return { status: res.status, cache: res.headers.get("cache-control") };
  });
  expect(response).toEqual({ status: 200, cache: expect.stringContaining("no-store") });
  expect(await page.evaluate(async () => (await fetch("/api/v1/admin/orders?tab=bogus")).status)).toBe(400);
  expect((await page.goto("/en/admin/orders"))?.status()).toBe(200);
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the list and its badges pass axe, in the right direction`, async ({ page }) => {
        test.setTimeout(120_000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await admin.signIn(page);
        const prefix = locale === "en" ? "/en" : "";
        await gotoHydrated(page, `${prefix}/admin/orders?q=${TAG}&tab=all`);
        await expect(rows(page).first()).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
        expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(scheme === "dark");
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        await page.waitForFunction(() => document.getAnimations().length === 0);
        // The breadcrumb's contrast is the admin shell's own (the other admin specs switch the rule off); the rest, badges included, is checked.
        const results = await new AxeBuilder({ page }).exclude("[data-slot='breadcrumb-item']").analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
      });
    }
  }
}
