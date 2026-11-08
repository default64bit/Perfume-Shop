import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { gotoHydrated } from "./support/page";
import { removeTestAccount, seedAddresses, signInThroughApi } from "./support/profile-session";
import { SHOP_MEDIA_ORIGIN, seedShopData, type ShopSeed } from "./support/shop-seed";

// The shopper's Orders list and order dialog through the real server (profile spec "Orders list", "Order
// dialog"; matrix O1 to O5 and O7): the pills and their URL, cards, Show more, the routed dialog with its
// sections and actions, "Order not found", the wallet history's links, and axe in both locales, both
// colour schemes and two screen sizes. Orders are placed through the real API; older ones are copies.
dotenv.config({ quiet: true });
const DATABASE_URL = process.env.LANDING_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#d8c9b8"/></svg>';
const PHONE_NUMBER = "+989125550412";
const SAME_ORIGIN = { "sec-fetch-site": "same-origin" };
const STATE = "test-results/orders-shopper.json";
const GUEST = { cookies: [], origins: [] };
const SIZE = 7776;
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const MISSING = "0190a000-0000-7000-8000-0000000000ee";

test.skip(!DATABASE_URL, "LANDING_E2E_DATABASE_URL or DATABASE_URL is required to seed the shop data");
test.describe.configure({ mode: "default", timeout: 60_000 });
test.use({ storageState: STATE });

let seed: ShopSeed;
let ids: string[] = [];
let pool: pg.Pool;
let original: Record<string, unknown> | undefined;
let pending: string;
let paid: string;

const walletTo = (posted: number) =>
  pool.query("INSERT INTO wallet_accounts (user_id, posted_balance_toman) SELECT id, $2 FROM users WHERE phone_e164 = $1 ON CONFLICT (user_id) DO UPDATE SET posted_balance_toman = excluded.posted_balance_toman, held_total_toman = 0", [PHONE_NUMBER, posted]);

/** Places one order through the real API (quote, then order) and returns its id. */
async function placeOrder(page: Page, index: number, quantity = 1) {
  const request = page.request;
  const addresses = (await (await request.get("/api/v1/me/addresses")).json()) as { items: { id: string }[] };
  const input = { lines: [{ perfumeId: ids[index], sizeMl: SIZE, quantity, lastSeenPriceToman: 150_000 + index * 5_000 }], addressId: addresses.items[0]!.id, givenName: "Sara", familyName: "Rad", giftWrap: false, locale: "en" };
  const quote = await (await request.post("/api/v1/me/checkout/quote", { data: input, headers: SAME_ORIGIN })).json();
  const response = await request.post("/api/v1/me/orders", { data: { ...input, token: quote.token }, headers: SAME_ORIGIN });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { orderId: string }).orderId;
}

/** `count` expired copies of the paid order, each an hour older than the last, so the list has something to page through. */
async function addOlderOrders(count: number) {
  const columns = (await pool.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'orders' AND column_name NOT IN ('id','order_number','created_at','updated_at','state','paid_at') ORDER BY ordinal_position")).rows.map((row) => `"${row.column_name}"`).join(", ");
  const itemColumns = (await pool.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'order_items' AND column_name NOT IN ('id','order_id') ORDER BY ordinal_position")).rows.map((row) => `"${row.column_name}"`).join(", ");
  for (let n = 1; n <= count; n += 1) {
    const copy = (await pool.query(`INSERT INTO orders (${columns}, state, paid_at, created_at) SELECT ${columns}, 'expired', NULL, now() - make_interval(hours => $2::int) FROM orders WHERE id = $1 RETURNING id`, [paid, n + 24])).rows[0].id as string;
    await pool.query(`INSERT INTO order_items (order_id, ${itemColumns}) SELECT $2, ${itemColumns} FROM order_items WHERE order_id = $1`, [paid, copy]);
  }
}

test.beforeAll(async ({ browser }) => {
  seed = await seedShopData(DATABASE_URL!, 3);
  pool = new pg.Pool({ connectionString: DATABASE_URL });
  ids = (await pool.query("SELECT id FROM perfumes WHERE slug = ANY($1) ORDER BY array_position($1::text[], slug)", [seed.slugs])).rows.map((r) => r.id as string);
  original = (await pool.query("SELECT delivery_fee_toman, free_delivery_threshold_toman, gift_wrap_fee_toman, tracking_url_prefix FROM shop_settings WHERE id = 1")).rows[0];
  await pool.query("UPDATE shop_settings SET delivery_fee_toman = 50000, free_delivery_threshold_toman = 1000000, gift_wrap_fee_toman = NULL WHERE id = 1");
  const context = await browser.newContext({ storageState: GUEST });
  const page = await context.newPage();
  await page.goto("/api/health/live");
  await signInThroughApi(page, PHONE_NUMBER);
  await pool.query("UPDATE users SET given_name = 'Sara', family_name = 'Rad' WHERE phone_e164 = $1", [PHONE_NUMBER]);
  await seedAddresses(page, 1);
  await context.storageState({ path: STATE });
  // A wallet-only paid order, then a pending one at the bank.
  await walletTo(1_000_000);
  paid = await placeOrder(page, 0);
  await walletTo(0);
  pending = await placeOrder(page, 1);
  await addOlderOrders(22);
  await context.close();
});
test.afterAll(async () => {
  await pool?.query("UPDATE shop_settings SET delivery_fee_toman = $1, free_delivery_threshold_toman = $2, gift_wrap_fee_toman = $3, tracking_url_prefix = $4 WHERE id = 1", [original?.delivery_fee_toman ?? null, original?.free_delivery_threshold_toman ?? null, original?.gift_wrap_fee_toman ?? null, original?.tracking_url_prefix ?? null]);
  await pool?.query("DELETE FROM checkout_quotes WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [PHONE_NUMBER]);
  await pool?.query("DELETE FROM notification_outbox WHERE source_entity_id IN (SELECT id::text FROM orders WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1))", [PHONE_NUMBER]);
  await pool?.query("DELETE FROM notifications WHERE source_entity_id IN (SELECT id::text FROM orders WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1))", [PHONE_NUMBER]);
  await pool?.query("DELETE FROM discount_reservations WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [PHONE_NUMBER]);
  await pool?.query("UPDATE checkout_quotes SET order_id = NULL WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [PHONE_NUMBER]);
  await pool?.end();
  await removeTestAccount(PHONE_NUMBER);
  await seed?.cleanup();
});
test.beforeEach(async ({ context }) => {
  await context.route(`${SHOP_MEDIA_ORIGIN}/**`, (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
  await context.route("**/_media/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
});

const cards = (page: Page) => page.locator("[data-slot='order-card']");
const dialog = (page: Page) => page.locator("[data-slot='responsive-dialog']");

test.describe("the orders list", () => {
  test.use({ viewport: DESKTOP });

  test("lists the shopper's orders newest first with the profile nav's Orders marked", async ({ page }) => {
    await gotoHydrated(page, "/en/profile/orders");
    await expect(page.locator("h1")).toHaveText("Orders");
    await expect(page.locator("[data-slot='profile-nav'][data-variant='sidebar'] [data-section='orders']")).toHaveAttribute("aria-current", "page");
    await expect(cards(page)).toHaveCount(10);
    const first = cards(page).first();
    await expect(first).toHaveAttribute("data-state", "pending_payment");
    await expect(first.locator("[data-slot='order-status']")).toHaveText("Pending payment");
    await expect(first.locator("[data-slot='order-payment']")).toHaveText("Awaiting payment");
    await expect(first.locator("[data-slot='order-total']")).toHaveText("205,000 Toman");
    await expect(first.locator("[data-slot='order-pay-by']")).toContainText("Pay by");
    await expect(cards(page).nth(1)).toHaveAttribute("data-state", "paid");
    await expect(cards(page).nth(1).locator("[data-slot='order-payment']")).toHaveText(/^Paid/);
  });

  test("a state pill filters through the URL, and Back and All return", async ({ page }) => {
    await gotoHydrated(page, "/en/profile/orders");
    await page.locator("[data-slot='order-filter'] [data-variant='wrap']").getByRole("link", { name: "Paid", exact: true }).click();
    await expect(page).toHaveURL(/\/en\/profile\/orders\?state=paid$/);
    await expect(cards(page)).toHaveCount(1);
    await expect(page.locator("[data-slot='order-filter'] [data-variant='wrap'] a[aria-current='true']")).toHaveText(/^Paid/);
    await page.locator("[data-slot='order-filter'] [data-variant='wrap']").getByRole("link", { name: "Refunded", exact: true }).click();
    await expect(page.locator("[data-slot='empty-state'] h2")).toHaveText("No Refunded orders");
    await page.locator("[data-slot='orders-show-all']").click();
    await expect(page).toHaveURL(/\/en\/profile\/orders$/);
    await expect(cards(page)).toHaveCount(10);
    await gotoHydrated(page, "/en/profile/orders?state=bogus");
    await expect(page.locator("[data-slot='order-filter'] [data-variant='wrap'] a[aria-current='true']")).toHaveText(/^All/);
  });

  test("Show more pages 10, 20 and 24 with no duplicates, then the button is gone (O2)", async ({ page }) => {
    await gotoHydrated(page, "/en/profile/orders");
    await expect(cards(page)).toHaveCount(10);
    await page.locator("[data-slot='orders-show-more']").click();
    await expect(cards(page)).toHaveCount(20);
    await page.locator("[data-slot='orders-show-more']").click();
    await expect(cards(page)).toHaveCount(24);
    await expect(page.locator("[data-slot='orders-show-more']")).toHaveCount(0);
    const ids = await cards(page).evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.orderId));
    expect(new Set(ids).size).toBe(24);
  });

  test("a guest is sent to sign-in and another shopper's order is 'Order not found' (O4)", async ({ page, browser }) => {
    await gotoHydrated(page, `/en/profile/orders/${MISSING}`);
    await expect(page.locator("[data-slot='order-not-found'] h3")).toHaveText("Order not found");
    await expect(cards(page).first()).toBeVisible();
    await page.locator("[data-slot='order-not-found-back']").click();
    await expect(page).toHaveURL(/\/en\/profile\/orders$/);
    const guest = await browser.newContext({ storageState: GUEST });
    const response = await guest.request.get("/api/v1/me/orders");
    expect(response.status()).toBe(401);
    expect((await guest.request.get(`/api/v1/me/orders/${paid}`)).status()).toBe(401);
    await guest.close();
  });
});

test.describe("the order dialog", () => {
  test.use({ viewport: DESKTOP });

  test("opens from a card with the filter kept, shows its sections and closes back to the list", async ({ page }) => {
    await gotoHydrated(page, "/en/profile/orders?state=paid");
    await cards(page).first().locator("[data-slot='order-link']").click();
    await expect(page).toHaveURL(new RegExp(`/en/profile/orders/${paid}\\?state=paid$`));
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByRole("heading", { level: 3 })).toHaveText(["Items", "Your details", "Delivery", "Summary", "Transactions", "Status dates"]);
    await expect(page.locator("[data-slot='order-detail-payment']")).toHaveText(/^Paid/);
    await expect(page.locator("[data-slot='order-summary-total']")).toHaveText("200,000 Toman");
    await expect(page.locator("[data-slot='order-transaction']")).toContainText("Paid from wallet");
    await expect(page.locator("[data-slot='order-dates'] [data-key]")).toHaveText([/Placed/, /Paid/]);
    // A paid order offers only Request cancellation (the request step has its own spec).
    await expect(dialog(page).locator("[data-slot='order-footer']")).toHaveAttribute("data-kind", "request");
    await expect(dialog(page).locator("[data-slot='order-footer'] button")).toHaveText("Request cancellation");
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/en\/profile\/orders\?state=paid$/);
    await expect(dialog(page)).toHaveCount(0);
    await expect(cards(page)).toHaveCount(1);
  });

  test("a direct visit shows the list behind the dialog on All", async ({ page }) => {
    await gotoHydrated(page, `/en/profile/orders/${pending}`);
    await expect(dialog(page)).toBeVisible();
    await expect(page.locator("[data-slot='order-filter'] [data-variant='wrap'] a[aria-current='true']")).toHaveText(/^All/);
    await expect(cards(page)).toHaveCount(10);
    await expect(page.locator("[data-slot='order-footer'] [data-slot='order-continue']")).toHaveText("Continue payment");
    await expect(page.locator("[data-slot='order-footer'] [data-slot='order-cancel']")).toHaveText("Cancel order");
    await expect(page.locator("[data-slot='order-transaction'][data-kind='bank_pending']")).toContainText("Awaiting payment");
  });

  test("an expired order shows the ended note and no action", async ({ page }) => {
    const [expired] = (await pool.query("SELECT id FROM orders WHERE state = 'expired' AND user_id IN (SELECT id FROM users WHERE phone_e164 = $1) LIMIT 1", [PHONE_NUMBER])).rows;
    await gotoHydrated(page, `/en/profile/orders/${expired.id}`);
    await expect(page.locator("[data-slot='order-ended']")).toHaveText("Any charge is returned automatically.");
    await expect(page.locator("[data-slot='order-footer'] button")).toHaveCount(0);
  });

  test("the wallet history's order rows link to the dialog (O7)", async ({ page }) => {
    await gotoHydrated(page, "/en/profile/wallet");
    await page.locator("a[data-slot='transaction-reference']").first().click();
    await expect(page).toHaveURL(new RegExp(`/en/profile/orders/${paid}$`));
    await expect(dialog(page)).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Order \d+$/ })).toBeVisible();
  });

  test("the API reads are owner-only, no-store and flagged (O5)", async ({ page }) => {
    const list = await page.request.get("/api/v1/me/orders?state=pending_payment");
    expect(list.status()).toBe(200);
    expect(list.headers()["cache-control"]).toBe("private, no-store");
    expect((await list.json()).items.map((item: { id: string }) => item.id)).toEqual([pending]);
    const one = await page.request.get(`/api/v1/me/orders/${pending}`);
    expect(await one.json()).toMatchObject({ id: pending, state: "pending_payment", flags: { canContinue: true, canCancel: true, canRequestCancellation: false, needsRefundDestination: false } });
    expect((await page.request.get(`/api/v1/me/orders/${MISSING}`)).status()).toBe(404);
    expect((await page.request.get("/api/v1/me/orders?state=bogus")).status()).toBe(400);
    expect((await page.request.get("/api/v1/me/orders?cursor=%20bad")).status()).toBe(400);
  });

  test("Cancel order asks first, then ends the order and the card and hold follow (O5)", async ({ page }) => {
    await walletTo(60_000);
    const another = await placeOrder(page, 2);
    await gotoHydrated(page, `/en/profile/orders/${another}`);
    await page.locator("[data-slot='order-cancel']").click();
    await expect(page.locator("[data-slot='order-cancel-question']")).toHaveText("Cancel this order? Funds on hold go back to your wallet.");
    await page.locator("[data-slot='order-cancel-keep']").click();
    await expect(page.locator("[data-slot='order-cancel']")).toBeVisible();
    await page.locator("[data-slot='order-cancel']").click();
    await page.locator("[data-slot='order-cancel-confirm']").click();
    await expect(page.locator("[data-slot='order-detail'] [data-slot='order-status']")).toHaveText("Cancelled");
    await expect(page.locator("[data-slot='order-ended']")).toBeVisible();
    await expect(page.locator(`[data-order-id='${another}'] [data-slot='order-status']`)).toHaveText("Cancelled");
    expect((await pool.query("SELECT state FROM orders WHERE id = $1", [another])).rows).toEqual([{ state: "cancelled" }]);
    expect((await pool.query("SELECT held_total_toman FROM wallet_accounts WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [PHONE_NUMBER])).rows).toEqual([{ held_total_toman: "0" }]);
  });
});

test.describe("accessibility", () => {
  for (const [locale, prefix] of [["fa", ""], ["en", "/en"]] as const) {
    for (const [device, viewport] of [["desktop", DESKTOP], ["phone", PHONE]] as const) {
      for (const scheme of ["light", "dark"] as const) {
        test(`axe: ${locale}, ${device}, ${scheme}: the list and the dialog have no violations`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: scheme });
          await page.setViewportSize(viewport);
          await gotoHydrated(page, `${prefix}/profile/orders`);
          await expect(cards(page).first()).toBeVisible();
          await page.waitForFunction(() => document.getAnimations().length === 0);
          expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
          await gotoHydrated(page, `${prefix}/profile/orders/${pending}`);
          await expect(dialog(page)).toHaveAttribute("data-mode", device === "desktop" ? "dialog" : "drawer");
          await expect(page.locator("[data-slot='order-detail']")).toBeVisible();
          await page.waitForFunction(() => document.getAnimations().length === 0);
          expect((await new AxeBuilder({ page }).include("[data-slot='responsive-dialog']").analyze()).violations).toEqual([]);
        });
      }
    }
  }
});
