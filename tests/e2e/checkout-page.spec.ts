import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { gotoHydrated, waitForHydration } from "./support/page";
import { removeTestAccount, removeWalletData, seedAddresses, signInThroughApi } from "./support/profile-session";
import { SHOP_MEDIA_ORIGIN, seedShopData, type ShopSeed } from "./support/shop-seed";

// The checkout page and its live quote through the real server (checkout spec "Checkout page", "The
// live quote is the confirmation"; matrix C3 and C4): the cards with the account's data, real prices and
// the delivery rules, the discount code and its motion, the wallet split, the redirects to the cart,
// the quote endpoint's guards, and axe in both locales, both colour schemes, two screen sizes and under
// reduced motion. The settings are one shared row, restored afterwards.
dotenv.config({ quiet: true });
const DATABASE_URL = process.env.LANDING_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#d8c9b8"/></svg>';
const SHOPPER_PHONE = "+989125550411";
const CODE = "E2ECHECKOUT10";
const SAME_ORIGIN = { "sec-fetch-site": "same-origin" };
// One sign-in for the whole file (the sign-in code is rate limited per phone and address); every test reuses its cookies.
const STATE = "test-results/checkout-shopper.json";
const GUEST = { cookies: [], origins: [] };

test.skip(!DATABASE_URL, "LANDING_E2E_DATABASE_URL or DATABASE_URL is required to seed the shop data");
test.describe.configure({ mode: "default", timeout: 60_000 });
test.use({ storageState: STATE });

let seed: ShopSeed;
let ids: string[] = [];
let pool: pg.Pool;
let original: Record<string, unknown> | undefined;

test.beforeAll(async ({ browser }) => {
  seed = await seedShopData(DATABASE_URL!, 5);
  pool = new pg.Pool({ connectionString: DATABASE_URL });
  ids = (await pool.query("SELECT id FROM perfumes WHERE slug = ANY($1) ORDER BY array_position($1::text[], slug)", [seed.slugs])).rows.map((r) => r.id as string);
  original = (await pool.query("SELECT delivery_fee_toman, free_delivery_threshold_toman, gift_wrap_fee_toman FROM shop_settings WHERE id = 1")).rows[0];
  await pool.query("INSERT INTO discount_codes (code, percentage, starts_at, ends_at) VALUES ($1, 10, now() - interval '1 day', now() + interval '30 days') ON CONFLICT DO NOTHING", [CODE]);
  // The shopper exists with names and two saved addresses (the first becomes the default).
  const context = await browser.newContext({ storageState: GUEST });
  const page = await context.newPage();
  await page.goto("/api/health/live");
  await signInThroughApi(page, SHOPPER_PHONE);
  await pool.query("UPDATE users SET given_name = 'Sara', family_name = 'Rad' WHERE phone_e164 = $1", [SHOPPER_PHONE]);
  await seedAddresses(page, 2);
  await context.storageState({ path: STATE });
  await context.close();
});
test.afterAll(async () => {
  await pool?.query("UPDATE shop_settings SET delivery_fee_toman = $1, free_delivery_threshold_toman = $2, gift_wrap_fee_toman = $3 WHERE id = 1", [original?.delivery_fee_toman ?? null, original?.free_delivery_threshold_toman ?? null, original?.gift_wrap_fee_toman ?? null]);
  await pool?.query("DELETE FROM checkout_quotes WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [SHOPPER_PHONE]);
  await clearOrders();
  await pool?.query("DELETE FROM discount_codes WHERE code = $1", [CODE]);
  await pool?.end();
  // The account's orders reference the seeded perfumes, so they go first.
  await removeTestAccount(SHOPPER_PHONE);
  await seed?.cleanup();
});
/** The shopper's spendable balance (no holds); every test starts from an empty wallet. */
const setWallet = (posted: number) =>
  pool.query(
    "INSERT INTO wallet_accounts (user_id, posted_balance_toman) SELECT id, $2 FROM users WHERE phone_e164 = $1 ON CONFLICT (user_id) DO UPDATE SET posted_balance_toman = excluded.posted_balance_toman",
    [SHOPPER_PHONE, posted],
  );
/**
 * Removes the orders the shopper placed and everything that points at them (notification rows, the
 * redemption, the wallet), so each test counts only its own.
 */
async function clearOrders() {
  const orderIds = ((await pool.query("SELECT id FROM orders WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [SHOPPER_PHONE])).rows).map((row) => row.id as string);
  if (orderIds.length === 0) return;
  await pool.query("DELETE FROM notification_outbox WHERE source_entity_id = ANY($1)", [orderIds]);
  await pool.query("DELETE FROM notifications WHERE source_entity_id = ANY($1)", [orderIds]);
  await pool.query("DELETE FROM discount_reservations WHERE order_id = ANY($1)", [orderIds]);
  await pool.query("UPDATE checkout_quotes SET order_id = NULL WHERE order_id = ANY($1)", [orderIds]);
  await pool.query("UPDATE discount_codes SET used_count = 0 WHERE code = $1", [CODE]);
  await removeWalletData(SHOPPER_PHONE);
}
const configure = (fee: number | null, threshold: number | null, giftWrap: number | null) =>
  pool.query("UPDATE shop_settings SET delivery_fee_toman = $1, free_delivery_threshold_toman = $2, gift_wrap_fee_toman = $3 WHERE id = 1", [fee, threshold, giftWrap]);
test.beforeEach(async ({ context }) => {
  await configure(50_000, 1_000_000, 30_000);
  await pool.query("UPDATE wallet_accounts SET posted_balance_toman = 0, held_total_toman = 0 WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [SHOPPER_PHONE]);
  await context.route(`${SHOP_MEDIA_ORIGIN}/**`, (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
  await context.route("**/_media/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
});

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
// The seed's one enabled size is 7776 ml; prices are 150,000 + 5,000 per index; index 4 is unavailable.
const SIZE = 7776;
const cartLine = (index: number, quantity: number, unitPriceToman = 150_000 + index * 5_000) => ({
  perfumeId: ids[index],
  slug: seed.slugs[index],
  name: seed.names[index],
  image: { url: `${SHOP_MEDIA_ORIGIN}/e2e-shop/p${index + 1}.webp`, alt: { fa: "ع", en: "pic" }, width: 600, height: 800 },
  sizeMl: SIZE,
  unitPriceToman,
  quantity,
});
async function seedCart(page: Page, lines: ReturnType<typeof cartLine>[]) {
  // Once per tab: a bank round trip loads several documents, and the cart must stay as the checkout left it.
  await page.addInitScript((value) => {
    if (sessionStorage.getItem("e2e-cart-seeded")) return;
    sessionStorage.setItem("e2e-cart-seeded", "1");
    localStorage.setItem("perfume-shop:cart:v1", value);
  }, JSON.stringify({ v: 1, savedAt: Date.now(), lines }));
}
const openCheckout = (page: Page, path = "/en/checkout") => gotoHydrated(page, path);
/** Ticks a storefront checkbox the way a shopper does: by pressing its row. */
const tick = (page: Page, slot: string) => page.locator(`label:has(input[data-slot='${slot}'])`).click();
const total = (page: Page) => page.locator("[data-slot='checkout-total']");
/** Waits for the summary to show a quote (the first answer). */
const quoted = (page: Page) => expect(page.locator("[data-slot='checkout-rows']")).toBeVisible();

test.describe("checkout page (desktop)", () => {
  test.use({ viewport: DESKTOP });

  test("shows the cards with the account's data and a real server quote", async ({ page }) => {
    await seedCart(page, [cartLine(0, 1), cartLine(1, 2)]);
    await openCheckout(page);
    await quoted(page);
    await expect(page).toHaveTitle(/Checkout/);
    expect(await page.locator("meta[name=robots]").getAttribute("content")).toBe("noindex");
    await expect(page.locator("#checkout-given-name")).toHaveValue("Sara");
    await expect(page.locator("#checkout-family-name")).toHaveValue("Rad");
    await expect(page.locator("#checkout-phone")).toHaveValue("0912 555 0411");
    await expect(page.locator("#checkout-phone")).toHaveAttribute("readonly", "");
    await expect(page.locator("[data-slot='checkout-address']")).toHaveCount(2);
    await expect(page.locator("[data-slot='checkout-address'][data-selected]")).toHaveCount(1);
    // 150,000 + 2 x 155,000 = 460,000 merchandise, + 50,000 delivery.
    await expect(page.locator("[data-slot='checkout-merchandise']")).toHaveText("460,000");
    await expect(page.locator("[data-slot='checkout-delivery-row']")).toHaveText("50,000");
    await expect(total(page)).toHaveAttribute("data-value", "510000");
    await expect(page.locator("[data-slot='checkout-bank']")).toHaveAttribute("data-value", "510000");
    await expect(page.locator("[data-slot='checkout-summary'] [data-slot='checkout-submit']")).toHaveText("Continue to payment");
    await expect(page.locator("[data-slot='checkout-delivery-fee']")).toHaveText("50,000 Toman");
    await expect(page.locator("[data-slot='checkout-gift-wrap-fee']")).toHaveText("30,000 Toman");
    // The cart page's link back, and no active header item.
    await expect(page.locator("[data-slot='checkout-back']")).toHaveAttribute("href", "/en/cart");
    await expect(page.locator("header [aria-current='page']")).toHaveCount(0);
  });

  test("delivery is Free once merchandise reaches the threshold, and gift wrap adds its fee", async ({ page }) => {
    await configure(50_000, 400_000, 30_000);
    await seedCart(page, [cartLine(0, 3)]);
    await openCheckout(page);
    await quoted(page);
    await expect(page.locator("[data-slot='checkout-delivery-row']")).toHaveText("Free");
    await expect(total(page)).toHaveAttribute("data-value", "450000");
    await tick(page, "checkout-gift-wrap");
    await expect(total(page)).toHaveAttribute("data-value", "480000");
    await expect(page.locator("[data-slot='checkout-giftwrap-row']")).toBeVisible();
  });

  test("offers no gift wrap while its fee is unset", async ({ page }) => {
    await configure(50_000, 1_000_000, null);
    await seedCart(page, [cartLine(0, 1)]);
    await openCheckout(page);
    await quoted(page);
    await expect(page.locator("[data-slot='checkout-gift-wrap']")).toHaveCount(0);
  });

  test("lists a changed price with the old one and never rewrites the stored price", async ({ page }) => {
    await seedCart(page, [cartLine(0, 1, 120_000)]);
    await openCheckout(page);
    await quoted(page);
    await expect(page.locator("[data-slot='checkout-price-changed']")).toContainText("Prices changed since you added these items");
    await expect(page.locator("[data-slot='checkout-price-changed-row']")).toContainText("120,000 → 150,000 Toman");
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("perfume-shop:cart:v1")!).lines[0].unitPriceToman)).toBe(120_000);
  });

  test("Send to another person reveals the Recipient card with the address's phone", async ({ page }) => {
    await seedCart(page, [cartLine(0, 1)]);
    await openCheckout(page);
    await quoted(page);
    await tick(page, "checkout-send-other");
    await expect(page.locator("[data-slot='checkout-recipient']")).toBeVisible();
    await expect(page.locator("#checkout-recipient-phone")).toHaveValue("0912 111 2233");
    await page.locator("#checkout-recipient-given-name").fill("Mina");
    await page.locator("#checkout-recipient-family-name").fill("Ahmadi");
    await page.locator("[data-slot='checkout-submit']").first().click();
    await expect(page.locator("[data-slot='checkout-recipient'] [data-slot='text-field-error']")).toHaveCount(0);
  });

  test("Continue reveals what is missing and focuses the first problem (C3)", async ({ page }) => {
    await seedCart(page, [cartLine(0, 1)]);
    await openCheckout(page);
    await quoted(page);
    await page.locator("#checkout-given-name").fill("");
    await expect(page.locator("[data-slot='checkout-submit']").first()).toBeEnabled();
    await page.locator("#checkout-telephone").fill("12");
    await page.locator("[data-slot='checkout-submit']").first().click();
    await expect(page.locator("#checkout-given-name")).toBeFocused();
    await expect(page.locator("[data-slot='text-field-error']").first()).toHaveText("Enter this field.");
    await expect(page.locator("#checkout-telephone")).toHaveAttribute("aria-invalid", "true");
  });

  test("a valid code pops in and lowers the total; Remove brings it back; a rejected one explains itself (C3)", async ({ page }) => {
    await seedCart(page, [cartLine(0, 2)]);
    await openCheckout(page);
    await quoted(page);
    await expect(total(page)).toHaveAttribute("data-value", "350000");
    await page.locator("#checkout-discount-input").fill("NOPE-CODE");
    await page.locator("[data-slot='checkout-discount-apply']").click();
    await expect(page.locator("[data-slot='checkout-discount-error']")).toHaveText("This code isn't valid.");
    await expect(page.locator("#checkout-discount-input")).toHaveAttribute("aria-invalid", "true");
    await expect(total(page)).toHaveAttribute("data-value", "350000");
    await expect(page.locator("[data-slot='checkout-live']")).toHaveText("This code isn't valid.");
    await page.locator("#checkout-discount-input").fill(CODE.toLowerCase());
    await page.locator("[data-slot='checkout-discount-apply']").click();
    await expect(page.locator("[data-slot='checkout-discount-chip']")).toContainText(CODE);
    await expect(page.locator("[data-slot='checkout-discount-percent']")).toHaveText("10% off");
    // 10% of 300,000 merchandise = 30,000; 300,000 - 30,000 + 50,000 delivery.
    await expect(page.locator("[data-slot='checkout-discount-row']")).toContainText("−30,000");
    await expect(total(page)).toHaveAttribute("data-value", "320000");
    await expect(page.locator("[data-slot='checkout-live']")).toContainText("Discount applied");
    // Looking reserved nothing.
    expect((await pool.query("SELECT used_count FROM discount_codes WHERE code = $1", [CODE])).rows[0].used_count).toBe(0);
    await page.locator("[data-slot='checkout-discount-remove']").click();
    await expect(total(page)).toHaveAttribute("data-value", "350000");
    await expect(page.locator("#checkout-discount-input")).toHaveValue("");
  });

  test("the wallet pays first: the split block and Place order when it covers everything", async ({ page }) => {
    await seedCart(page, [cartLine(0, 1)]);
    await openCheckout(page);
    await quoted(page);
    await setWallet(120_000);
    // 150,000 + 50,000 = 200,000: 120,000 from the wallet, 80,000 at the bank.
    await page.reload();
    await quoted(page);
    await expect(page.locator("[data-slot='checkout-wallet']")).toHaveText("−120,000");
    await expect(page.locator("[data-slot='checkout-bank']")).toHaveAttribute("data-value", "80000");
    await expect(page.locator("[data-slot='checkout-payment']")).toContainText("Your wallet is used first.");
    await setWallet(5_000_000);
    await page.reload();
    await quoted(page);
    await expect(page.locator("[data-slot='checkout-paid-in-full']")).toHaveText("Paid in full from your wallet");
    await expect(page.locator("[data-slot='checkout-summary'] [data-slot='checkout-submit']")).toHaveText("Place order");
  });

  test("sends the shopper back to the cart for an empty cart", async ({ page }) => {
    await openCheckout(page);
    await expect(page).toHaveURL(/\/en\/cart$/);
  });

  test("sends the shopper back to the cart for an unpurchasable line", async ({ page }) => {
    await seedCart(page, [cartLine(0, 1), cartLine(4, 1)]);
    await openCheckout(page);
    await expect(page).toHaveURL(/\/en\/cart$/);
  });

  test("a closed checkout shows the notice and a disabled submit", async ({ page }) => {
    await configure(null, null, null);
    await seedCart(page, [cartLine(0, 1)]);
    await openCheckout(page);
    await expect(page.locator("[data-slot='checkout-closed']")).toHaveText("Ordering is temporarily unavailable. Your cart is saved.");
    await expect(page.locator("[data-slot='checkout-summary'] [data-slot='checkout-submit']")).toBeDisabled();
  });

  test.describe("a guest", () => {
    test.use({ storageState: GUEST });
    test("is sent to sign-in with the checkout as the way back", async ({ page }) => {
      await seedCart(page, [cartLine(0, 1)]);
      await page.goto("/en/checkout");
      await expect(page).toHaveURL(/\/en\/sign-in\?redirect=%2Fen%2Fcheckout$/);
    });
  });

  test("asks again after a typing pause, not on every key, and shows a server failure with Retry", async ({ page }) => {
    await seedCart(page, [cartLine(0, 1)]);
    await openCheckout(page);
    await quoted(page);
    let asks = 0;
    await page.route("**/api/v1/me/checkout/quote", (route) => {
      asks += 1;
      return route.continue();
    });
    await page.locator("#checkout-telephone").pressSequentially("0211234", { delay: 40 });
    await expect(page.locator("[data-slot='checkout-submit']").first()).toBeEnabled();
    expect(asks).toBe(1);
    await page.unroute("**/api/v1/me/checkout/quote");
    await page.route("**/api/v1/me/checkout/quote", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ statusCode: 500, statusMessage: "x", data: { code: "internal_error" } }) }));
    await tick(page, "checkout-gift-wrap");
    await expect(page.locator("[data-slot='checkout-error']")).toContainText("We couldn't update your total.");
    await page.unroute("**/api/v1/me/checkout/quote");
    await page.locator("[data-slot='checkout-retry']").click();
    await expect(page.locator("[data-slot='checkout-error']")).toHaveCount(0);
    await quoted(page);
  });
});

test.describe("checkout page (phone)", () => {
  test.use({ viewport: PHONE });

  test("is one column with a sticky bar showing the total and the submit button above the tab bar", async ({ page }) => {
    await seedCart(page, [cartLine(0, 1)]);
    await openCheckout(page);
    await quoted(page);
    const bar = page.locator("[data-slot='checkout-sticky-bar']");
    await expect(bar.locator("[data-slot='checkout-bar-total']")).toHaveText("200,000 Toman");
    await expect(bar.locator("[data-slot='checkout-submit']")).toBeVisible();
    await expect(page.locator("[data-slot='checkout-summary'] [data-slot='checkout-submit']")).toBeHidden();
    const barBox = (await bar.boundingBox())!;
    const tabBox = (await page.locator("[data-slot='mobile-tab-bar']").boundingBox())!;
    expect(barBox.y + barBox.height).toBeLessThanOrEqual(tabBox.y);
    const details = (await page.locator("[data-slot='checkout-details']").boundingBox())!;
    const summary = (await page.locator("[data-slot='checkout-summary']").boundingBox())!;
    expect(summary.y).toBeGreaterThan(details.y + details.height);
  });
});

test.describe("quote endpoint", () => {
  const body = () => ({ lines: [{ perfumeId: ids[0], sizeMl: SIZE, quantity: 1, lastSeenPriceToman: 150_000 }], addressId: null, givenName: "Sara", familyName: "Rad", giftWrap: false, locale: "en" });

  test.describe("a guest", () => {
    test.use({ storageState: GUEST });
    test("is answered 401 and never cached", async ({ request }) => {
      const res = await request.post("/api/v1/me/checkout/quote", { data: body(), headers: SAME_ORIGIN });
      expect(res.status()).toBe(401);
      expect(res.headers()["cache-control"]).toContain("no-store");
    });
  });

  test("a signed-in shopper gets a no-store quote that stores only the token's hash, and a client total is refused", async ({ request }) => {
    const addresses = (await (await request.get("/api/v1/me/addresses")).json()) as { items: { id: string }[] };
    const res = await request.post("/api/v1/me/checkout/quote", { data: { ...body(), addressId: addresses.items[0]!.id }, headers: SAME_ORIGIN });
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("no-store");
    const quote = await res.json();
    expect(quote).toMatchObject({ merchandiseToman: 150_000, payableTotalToman: 200_000, fieldErrors: {} });
    expect(quote.token).toMatch(/^[\w-]{43}$/);
    const stored = (await pool.query("SELECT token_hash, total_toman FROM checkout_quotes WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1) ORDER BY created_at DESC LIMIT 1", [SHOPPER_PHONE])).rows[0];
    expect(stored.token_hash).not.toBe(quote.token);
    expect(Number(stored.total_toman)).toBe(200_000);
    const tampered = await request.post("/api/v1/me/checkout/quote", { data: { ...body(), payableTotalToman: 1 }, headers: SAME_ORIGIN });
    expect(tampered.status()).toBe(400);
  });

  test("refuses a quote request from another origin", async ({ request }) => {
    const res = await request.post("/api/v1/me/checkout/quote", { data: body(), headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" } });
    expect(res.status()).toBe(403);
  });
});

test.describe("placing a wallet-only order", () => {
  test.use({ viewport: DESKTOP });
  test.beforeEach(clearOrders);

  const orders = () => pool.query("SELECT * FROM orders WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1) ORDER BY order_number", [SHOPPER_PHONE]).then((r) => r.rows);
  const cartLines = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("perfume-shop:cart:v1") ?? '{"lines":[]}').lines.length as number);

  test("Place order settles from the wallet, empties the cart and lands on the paid result card", async ({ page }) => {
    await setWallet(5_000_000);
    await seedCart(page, [cartLine(0, 2)]);
    await openCheckout(page);
    await quoted(page);
    await page.locator("#checkout-discount-input").fill(CODE);
    await page.locator("[data-slot='checkout-discount-apply']").click();
    await expect(total(page)).toHaveAttribute("data-value", "320000");
    const submit = page.locator("[data-slot='checkout-summary'] [data-slot='checkout-submit']");
    await expect(submit).toHaveText("Place order");
    await submit.click();

    await expect(page).toHaveURL(/\/en\/checkout\/result\/[0-9a-f-]{36}$/);
    const card = page.locator("[data-slot='checkout-result']");
    await expect(card).toHaveAttribute("data-outcome", "paid");
    await expect(page.locator("h1")).toHaveText("Order placed");
    await expect(page.locator("[data-slot='result-body']")).toHaveText("Paid in full from your wallet.");
    await expect(page.locator("[data-slot='result-items'] summary")).toHaveText("Items · 320,000 Toman");
    await expect(page.locator("[data-slot='result-view-order']")).toHaveAttribute("href", /\/en\/profile\/orders\//);
    await expect(page.locator("[data-slot='result-continue']")).toHaveAttribute("href", "/en/shop");
    expect(await cartLines(page)).toBe(0);

    // The database holds what the page promised.
    const [order] = await orders();
    expect(order).toMatchObject({ state: "paid", payable_total_toman: "320000", discount_code: CODE, discount_toman: "30000", purchaser_phone_snapshot: SHOPPER_PHONE, recipient_given_name: "Sara" });
    expect(page.url()).toContain(order.id);
    expect((await pool.query("SELECT amount_toman, balance_after_toman FROM wallet_ledger_entries WHERE order_id = $1 AND type = 'order_debit'", [order.id])).rows).toEqual([{ amount_toman: "-320000", balance_after_toman: "4680000" }]);
    expect((await pool.query("SELECT status FROM discount_reservations WHERE order_id = $1", [order.id])).rows).toEqual([{ status: "consumed" }]);
    expect((await pool.query("SELECT event_key, locale, recipient FROM notification_outbox WHERE source_entity_id = $1", [order.id])).rows).toEqual([{ event_key: "order.paid", locale: "en", recipient: SHOPPER_PHONE }]);
    expect((await pool.query("SELECT type, required_permission FROM notifications WHERE source_entity_id = $1", [order.id])).rows).toEqual([{ type: "order.awaiting_processing", required_permission: "manage-order-fulfillment" }]);
  });

  test("a price that moved after the quote is refused with a notice and the new total; the next press places it", async ({ page }) => {
    await setWallet(5_000_000);
    await seedCart(page, [cartLine(0, 1)]);
    await openCheckout(page);
    await quoted(page);
    await expect(total(page)).toHaveAttribute("data-value", "200000");
    await pool.query("UPDATE perfume_size_prices SET price_toman = 160000 WHERE perfume_id = $1", [ids[0]]);
    try {
      await page.locator("[data-slot='checkout-summary'] [data-slot='checkout-submit']").click();
      await expect(page.locator("[data-slot='checkout-notice']")).toHaveText("Your total changed to 210,000 Toman. Check it and press again.");
      await expect(total(page)).toHaveAttribute("data-value", "210000");
      await expect(page.locator("[data-slot='checkout-price-changed-row']")).toContainText("150,000 → 160,000 Toman");
      await expect(page).toHaveURL(/\/en\/checkout$/);
      expect(await orders()).toHaveLength(0);
      expect(await cartLines(page)).toBe(1);
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem("perfume-shop:cart:v1")!).lines[0].unitPriceToman)).toBe(150_000);
      // Never resubmitted by itself.
      await page.waitForTimeout(800);
      expect(await orders()).toHaveLength(0);
      await page.locator("[data-slot='checkout-summary'] [data-slot='checkout-submit']").click();
      await expect(page).toHaveURL(/\/en\/checkout\/result\//);
      expect((await orders())[0]).toMatchObject({ state: "paid", payable_total_toman: "210000" });
    } finally {
      await pool.query("UPDATE perfume_size_prices SET price_toman = 150000 WHERE perfume_id = $1", [ids[0]]);
    }
  });

  test("the orders endpoint answers a guest 401 and a replay of a used token with the same order, 200", async ({ request, playwright }) => {
    const guest = await playwright.request.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL, storageState: GUEST });
    expect((await guest.post("/api/v1/me/orders", { data: { token: "x" }, headers: SAME_ORIGIN })).status()).toBe(401);
    await guest.dispose();

    await setWallet(5_000_000);
    const addresses = (await (await request.get("/api/v1/me/addresses")).json()) as { items: { id: string }[] };
    const input = { lines: [{ perfumeId: ids[1], sizeMl: SIZE, quantity: 1, lastSeenPriceToman: 155_000 }], addressId: addresses.items[0]!.id, givenName: "Sara", familyName: "Rad", giftWrap: false, locale: "en" };
    const quote = await (await request.post("/api/v1/me/checkout/quote", { data: input, headers: SAME_ORIGIN })).json();
    const first = await request.post("/api/v1/me/orders", { data: { ...input, token: quote.token }, headers: SAME_ORIGIN });
    expect(first.status()).toBe(201);
    expect(first.headers()["cache-control"]).toContain("no-store");
    const placed = await first.json();
    expect(placed).toMatchObject({ status: "paid", orderNumber: expect.any(Number) });
    const second = await request.post("/api/v1/me/orders", { data: { ...input, token: quote.token }, headers: SAME_ORIGIN });
    expect(second.status()).toBe(200);
    expect(await second.json()).toEqual(placed);
    expect(await orders()).toHaveLength(1);
    // A foreign origin never places anything.
    const cross = await request.post("/api/v1/me/orders", { data: { ...input, token: quote.token }, headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" } });
    expect(cross.status()).toBe(403);
    // The result read: the owner sees it; an unknown id is 404.
    const outcome = await request.get(`/api/v1/me/orders/${placed.orderId}/payment-outcome`);
    expect(outcome.status()).toBe(200);
    expect(outcome.headers()["cache-control"]).toContain("no-store");
    expect(await outcome.json()).toMatchObject({ outcome: "paid", orderNumber: placed.orderNumber, payableTotalToman: 205_000, walletToman: 205_000 });
    expect((await request.get("/api/v1/me/orders/0190a000-0000-7000-8000-000000000999/payment-outcome")).status()).toBe(404);
  });

  test("an unknown order id shows 'Order not found'", async ({ page }) => {
    await gotoHydrated(page, "/en/checkout/result/0190a000-0000-7000-8000-000000000999");
    await expect(page.locator("[data-slot='result-not-found'] h1")).toHaveText("Order not found");
  });
});

test.describe("paying at the bank", () => {
  test.use({ viewport: DESKTOP });
  test.beforeEach(clearOrders);

  const orderRows = () => pool.query("SELECT * FROM orders WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1) ORDER BY order_number", [SHOPPER_PHONE]).then((r) => r.rows);
  const cartLines = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("perfume-shop:cart:v1") ?? '{"lines":[]}').lines.length as number);
  const gatewayButton = (page: Page, name: string) => page.getByRole("button", { name });
  /** One line of 150,000 + 50,000 delivery = 200,000: 100,000 from the wallet, 100,000 at the bank. Ends on the gateway's page. */
  async function sendToTheBank(page: Page) {
    await setWallet(100_000);
    await seedCart(page, [cartLine(0, 1)]);
    await openCheckout(page);
    await quoted(page);
    await expect(page.locator("[data-slot='checkout-wallet']")).toHaveText("−100,000");
    await expect(page.locator("[data-slot='checkout-bank']")).toHaveAttribute("data-value", "100000");
    const submit = page.locator("[data-slot='checkout-summary'] [data-slot='checkout-submit']");
    await expect(submit).toHaveText("Continue to payment");
    await submit.click();
    await page.waitForURL(/\/dev\/mock-gateway\/MOCK-/);
  }

  test("Continue to payment holds the wallet part, sends the shopper to the bank, and a successful payment settles the order once", async ({ page }) => {
    await sendToTheBank(page);
    expect(await cartLines(page)).toBe(0);
    const [pending] = await orderRows();
    expect(pending).toMatchObject({ state: "pending_payment", payable_total_toman: "200000", paid_at: null });
    expect((await pool.query("SELECT amount_toman, status FROM wallet_holds WHERE order_id = $1", [pending.id])).rows).toEqual([{ amount_toman: "100000", status: "active" }]);
    expect((await pool.query("SELECT posted_balance_toman, held_total_toman FROM wallet_accounts WHERE user_id = $1", [pending.user_id])).rows).toEqual([{ posted_balance_toman: "100000", held_total_toman: "100000" }]);
    expect((await pool.query("SELECT amount_toman, status, redirect_count FROM payment_intents WHERE order_id = $1", [pending.id])).rows).toEqual([{ amount_toman: "100000", status: "open", redirect_count: 1 }]);
    expect((await pool.query("SELECT count(*)::int AS n FROM notification_outbox WHERE source_entity_id = $1", [pending.id])).rows[0].n).toBe(0);

    await gatewayButton(page, "Pay successfully").click();
    await page.waitForURL(/\/en\/checkout\/result\/[0-9a-f-]{36}$/);
    await expect(page.locator("[data-slot='checkout-result']")).toHaveAttribute("data-outcome", "paid");
    await expect(page.locator("[data-slot='result-body']")).toHaveText("Paid 100,000 Toman from your wallet and 100,000 Toman at the bank.");
    await expect(page.locator("[data-slot='result-items'] summary")).toHaveText("Items · 200,000 Toman");

    const [paid] = await orderRows();
    expect(paid).toMatchObject({ id: pending.id, state: "paid" });
    expect(paid.paid_at).toBeInstanceOf(Date);
    expect((await pool.query("SELECT amount_toman, balance_after_toman FROM wallet_ledger_entries WHERE order_id = $1 AND type = 'order_debit'", [paid.id])).rows).toEqual([{ amount_toman: "-100000", balance_after_toman: "0" }]);
    expect((await pool.query("SELECT posted_balance_toman, held_total_toman FROM wallet_accounts WHERE user_id = $1", [paid.user_id])).rows).toEqual([{ posted_balance_toman: "0", held_total_toman: "0" }]);
    expect((await pool.query("SELECT status FROM payment_intents WHERE order_id = $1", [paid.id])).rows).toEqual([{ status: "settled" }]);
    expect((await pool.query("SELECT event_key, recipient FROM notification_outbox WHERE source_entity_id = $1", [paid.id])).rows).toEqual([{ event_key: "order.paid", recipient: SHOPPER_PHONE }]);
    expect((await pool.query("SELECT type FROM notifications WHERE source_entity_id = $1", [paid.id])).rows).toEqual([{ type: "order.awaiting_processing" }]);
  });

  test("a duplicate callback lands on the same page and changes nothing", async ({ page, request }) => {
    await sendToTheBank(page);
    const authority = page.url().split("/").pop()!;
    await gatewayButton(page, "Pay successfully").click();
    await page.waitForURL(/\/en\/checkout\/result\//);
    const [paid] = await orderRows();
    for (let n = 0; n < 2; n += 1) {
      const replay = await request.get(`/api/v1/payments/callback/mock?Authority=${authority}&Status=OK`, { maxRedirects: 0 });
      expect(replay.status()).toBe(302);
      expect(replay.headers().location).toBe(`/en/checkout/result/${paid.id}`);
    }
    expect((await pool.query("SELECT count(*)::int AS n FROM wallet_ledger_entries WHERE order_id = $1 AND type = 'order_debit'", [paid.id])).rows[0].n).toBe(1);
    expect((await pool.query("SELECT count(*)::int AS n FROM notification_outbox WHERE source_entity_id = $1", [paid.id])).rows[0].n).toBe(1);
    expect((await pool.query("SELECT count(*)::int AS n FROM order_state_history WHERE order_id = $1", [paid.id])).rows[0].n).toBe(2);
  });

  test("cancelling at the gateway leaves the order pending; Continue payment starts a second redirect that can settle it", async ({ page }) => {
    await sendToTheBank(page);
    await gatewayButton(page, "Cancel at the gateway (NOK)").click();
    await page.waitForURL(/\/en\/checkout\/result\//);
    await waitForHydration(page);
    await expect(page.locator("h1")).toHaveText("Payment not completed");
    await expect(page.locator("[data-slot='result-body']")).toContainText("Pay by");
    expect((await orderRows())[0]).toMatchObject({ state: "pending_payment" });
    expect((await pool.query("SELECT status FROM wallet_holds")).rows).toEqual([{ status: "active" }]);
    await page.locator("[data-slot='result-pay-again']").click();
    await page.waitForURL(/\/dev\/mock-gateway\/MOCK-/);
    await gatewayButton(page, "Pay successfully").click();
    await page.waitForURL(/\/en\/checkout\/result\//);
    await expect(page.locator("[data-slot='checkout-result']")).toHaveAttribute("data-outcome", "paid");
    const [order] = await orderRows();
    expect(order.state).toBe("paid");
    expect((await pool.query("SELECT a.sequence, a.status FROM payment_attempts a JOIN payment_intents i ON i.id = a.intent_id WHERE i.order_id = $1 ORDER BY sequence", [order.id])).rows).toEqual([
      { sequence: 1, status: "failed" },
      { sequence: 2, status: "succeeded" },
    ]);
  });

  test("an inconclusive verification leaves the order pending under review, with the hold kept and no way to pay twice", async ({ page }) => {
    await sendToTheBank(page);
    await gatewayButton(page, "Verification is inconclusive (unknown)").click();
    await page.waitForURL(/\/en\/checkout\/result\//);
    await expect(page.locator("h1")).toHaveText("We couldn't confirm the payment yet");
    await expect(page.locator("[data-slot='result-body']")).toHaveText("The shop will check it. Nothing more is needed from you.");
    await expect(page.locator("[data-slot='result-pay-again']")).toHaveCount(0);
    const [order] = await orderRows();
    expect(order.state).toBe("pending_payment");
    expect((await pool.query("SELECT c.reason, c.status FROM payment_reconciliation_cases c JOIN payment_intents i ON i.id = c.payment_intent_id WHERE i.order_id = $1", [order.id])).rows).toEqual([{ reason: "unknown", status: "open" }]);
    expect((await pool.query("SELECT status FROM wallet_holds WHERE order_id = $1", [order.id])).rows).toEqual([{ status: "active" }]);
    expect((await pool.query("SELECT count(*)::int AS n FROM wallet_ledger_entries WHERE order_id = $1", [order.id])).rows[0].n).toBe(0);
    const again = await page.request.post(`/api/v1/me/orders/${order.id}/payment/redirect`, { headers: SAME_ORIGIN });
    expect(again.status()).toBe(409);
  });

  test("Cancel order on the result card asks first, then ends the order and gives the held funds back (C14)", async ({ page }) => {
    await sendToTheBank(page);
    await gatewayButton(page, "Cancel at the gateway (NOK)").click();
    await page.waitForURL(/\/en\/checkout\/result\//);
    await waitForHydration(page);
    await page.locator("[data-slot='result-cancel']").click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Cancel this order?");
    await expect(dialog).toContainText("Funds on hold go back to your wallet.");
    await dialog.getByRole("button", { name: "Keep order" }).click();
    expect((await orderRows())[0]).toMatchObject({ state: "pending_payment" });
    await page.locator("[data-slot='result-cancel']").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Cancel order" }).click();
    await expect(page.locator("h1")).toHaveText("This order is no longer payable");
    await expect(page.locator("[data-slot='result-cancel']")).toHaveCount(0);
    await expect(page.locator("[data-slot='result-live']")).toHaveText("Order cancelled");
    const [order] = await orderRows();
    expect(order.state).toBe("cancelled");
    expect((await pool.query("SELECT status FROM wallet_holds WHERE order_id = $1", [order.id])).rows).toEqual([{ status: "released" }]);
    expect((await pool.query("SELECT posted_balance_toman, held_total_toman FROM wallet_accounts WHERE user_id = $1", [order.user_id])).rows).toEqual([{ posted_balance_toman: "100000", held_total_toman: "0" }]);
    expect((await pool.query("SELECT status FROM payment_intents WHERE order_id = $1", [order.id])).rows).toEqual([{ status: "cancelled" }]);
    expect((await pool.query("SELECT to_state, actor_type FROM order_state_history WHERE order_id = $1 ORDER BY created_at, id", [order.id])).rows).toEqual([
      { to_state: "pending_payment", actor_type: "user" },
      { to_state: "cancelled", actor_type: "user" },
    ]);
  });

  test("a payment that arrives after the shopper cancelled is recorded, never taken, and the order stays cancelled (C13)", async ({ page, request }) => {
    await sendToTheBank(page);
    const authority = page.url().split("/").pop()!;
    const [order] = await orderRows();
    const cancelled = await page.request.post(`/api/v1/me/orders/${order.id}/cancel`, { headers: SAME_ORIGIN });
    expect(cancelled.status()).toBe(200);
    expect(cancelled.headers()["cache-control"]).toBe("private, no-store");
    expect(await cancelled.json()).toEqual({ status: "cancelled" });
    const again = await page.request.post(`/api/v1/me/orders/${order.id}/cancel`, { headers: SAME_ORIGIN });
    expect(again.status()).toBe(409);
    expect((await again.json()).data.code).toBe("order_not_cancellable");
    const late = await request.get(`/api/v1/payments/callback/mock?Authority=${authority}&Status=OK`, { maxRedirects: 0 });
    expect(late.status()).toBe(302);
    expect(late.headers().location).toBe(`/en/checkout/result/${order.id}`);
    expect((await orderRows())[0]).toMatchObject({ state: "cancelled", paid_at: null });
    expect((await pool.query("SELECT c.reason FROM payment_reconciliation_cases c JOIN payment_intents i ON i.id = c.payment_intent_id WHERE i.order_id = $1", [order.id])).rows).toEqual([{ reason: "superseded_success" }]);
    expect((await pool.query("SELECT count(*)::int AS n FROM wallet_ledger_entries WHERE order_id = $1", [order.id])).rows[0].n).toBe(0);
    await gotoHydrated(page, `/en/checkout/result/${order.id}`);
    await expect(page.locator("h1")).toHaveText("This order is no longer payable");
  });

  test("an order past its deadline is ended by the next read: expired, funds back, an ended card (C13)", async ({ page }) => {
    await sendToTheBank(page);
    const [order] = await orderRows();
    await pool.query("UPDATE payment_intents SET deadline_at = now() - interval '1 minute' WHERE order_id = $1", [order.id]);
    await gotoHydrated(page, `/en/checkout/result/${order.id}`);
    await expect(page.locator("h1")).toHaveText("This order is no longer payable");
    expect((await orderRows())[0]).toMatchObject({ state: "expired" });
    expect((await pool.query("SELECT status FROM wallet_holds WHERE order_id = $1", [order.id])).rows).toEqual([{ status: "released" }]);
    expect((await pool.query("SELECT held_total_toman FROM wallet_accounts WHERE user_id = $1", [order.user_id])).rows).toEqual([{ held_total_toman: "0" }]);
    expect((await pool.query("SELECT to_state, actor_type FROM order_state_history WHERE order_id = $1 ORDER BY created_at, id", [order.id])).rows.at(-1)).toEqual({ to_state: "expired", actor_type: "system" });
    expect((await pool.query("SELECT c.reason FROM payment_reconciliation_cases c JOIN payment_intents i ON i.id = c.payment_intent_id WHERE i.order_id = $1", [order.id])).rows).toEqual([{ reason: "no_callback" }]);
    const redirect = await page.request.post(`/api/v1/me/orders/${order.id}/payment/redirect`, { headers: SAME_ORIGIN });
    expect(redirect.status()).toBe(409);
    expect((await redirect.json()).data.code).toBe("order_not_payable");
  });

  test("coming back without paying shows the order as being checked, with a Refresh that never polls", async ({ page }) => {
    await sendToTheBank(page);
    const [order] = await orderRows();
    let reads = 0;
    await page.route("**/payment-outcome", (route) => {
      reads += 1;
      return route.continue();
    });
    await gotoHydrated(page, `/en/checkout/result/${order.id}`);
    await expect(page.locator("h1")).toHaveText("Checking your payment...");
    await page.waitForTimeout(1200);
    expect(reads).toBe(1);
    await page.locator("[data-slot='result-refresh']").click();
    await expect.poll(() => reads).toBe(2);
  });

  test("a payment that could not start would say so; the order stays pending and nothing is charged (API: the replay of its token)", async ({ request }) => {
    await setWallet(0);
    const addresses = (await (await request.get("/api/v1/me/addresses")).json()) as { items: { id: string }[] };
    const input = { lines: [{ perfumeId: ids[0], sizeMl: SIZE, quantity: 1, lastSeenPriceToman: 150_000 }], addressId: addresses.items[0]!.id, givenName: "Sara", familyName: "Rad", giftWrap: false, locale: "en" };
    const quote = await (await request.post("/api/v1/me/checkout/quote", { data: input, headers: SAME_ORIGIN })).json();
    const first = await request.post("/api/v1/me/orders", { data: { ...input, token: quote.token }, headers: SAME_ORIGIN });
    expect(first.status()).toBe(201);
    const placed = await first.json();
    expect(placed).toMatchObject({ status: "pending_payment", redirectUrl: expect.stringContaining("/dev/mock-gateway/MOCK-") });
    const second = await request.post("/api/v1/me/orders", { data: { ...input, token: quote.token }, headers: SAME_ORIGIN });
    expect(second.status()).toBe(200);
    const replay = await second.json();
    expect(replay).toMatchObject({ orderId: placed.orderId, status: "pending_payment" });
    expect(replay.redirectUrl).toBeUndefined();
    const outcome = await (await request.get(`/api/v1/me/orders/${placed.orderId}/payment-outcome`)).json();
    expect(outcome).toMatchObject({ outcome: "pending", canContinue: true, canCancel: true, startFailed: false, payableTotalToman: 200_000, walletToman: 0 });
  });
});

test.describe("the bank result cards", () => {
  let notCompleted: string;
  let underReview: string;
  test.beforeAll(async ({ browser }) => {
    await clearOrders();
    await setWallet(0);
    const context = await browser.newContext({ storageState: STATE });
    const request = context.request;
    const addresses = (await (await request.get("/api/v1/me/addresses")).json()) as { items: { id: string }[] };
    const place = async (index: number, scenario: "nok" | "unknown") => {
      const input = { lines: [{ perfumeId: ids[index], sizeMl: SIZE, quantity: 1, lastSeenPriceToman: 150_000 + index * 5_000 }], addressId: addresses.items[0]!.id, givenName: "Sara", familyName: "Rad", giftWrap: false, locale: "en" };
      const quote = await (await request.post("/api/v1/me/checkout/quote", { data: input, headers: SAME_ORIGIN })).json();
      const placed = (await (await request.post("/api/v1/me/orders", { data: { ...input, token: quote.token }, headers: SAME_ORIGIN })).json()) as { orderId: string; redirectUrl: string };
      // The gateway page scripts the ending and sends the browser back to the callback; follow both hops by hand.
      const chosen = await request.post(placed.redirectUrl, { form: { scenario }, maxRedirects: 0 });
      await request.get(chosen.headers().location!, { maxRedirects: 0 });
      return placed.orderId;
    };
    notCompleted = await place(0, "nok");
    underReview = await place(1, "unknown");
    await context.close();
  });

  for (const [locale, prefix] of [["fa", ""], ["en", "/en"]] as const) {
    for (const [variant, pick] of [["not completed", () => notCompleted], ["under review", () => underReview]] as const) {
      for (const [device, viewport] of [["desktop", DESKTOP], ["phone", PHONE]] as const) {
        for (const scheme of ["light", "dark"] as const) {
          test(`axe: ${locale}, ${device}, ${scheme}: the ${variant} card has no violations`, async ({ page }) => {
            await page.emulateMedia({ colorScheme: scheme });
            await page.setViewportSize(viewport);
            await gotoHydrated(page, `${prefix}/checkout/result/${pick()}`);
            await expect(page.locator("[data-slot='checkout-result']")).toHaveAttribute("data-outcome", variant === "under review" ? "under_review" : "not_completed");
            await page.waitForFunction(() => document.getAnimations().length === 0);
            expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
          });
        }
      }
    }
  }
});

test.describe("the result card", () => {
  let orderId: string;
  test.beforeAll(async ({ browser }) => {
    await setWallet(5_000_000);
    const context = await browser.newContext({ storageState: STATE });
    const request = context.request;
    const addresses = (await (await request.get("/api/v1/me/addresses")).json()) as { items: { id: string }[] };
    const input = { lines: [{ perfumeId: ids[2], sizeMl: SIZE, quantity: 2, lastSeenPriceToman: 160_000 }], addressId: addresses.items[0]!.id, givenName: "Sara", familyName: "Rad", giftWrap: false, locale: "en" };
    const quote = await (await request.post("/api/v1/me/checkout/quote", { data: input, headers: SAME_ORIGIN })).json();
    orderId = ((await (await request.post("/api/v1/me/orders", { data: { ...input, token: quote.token }, headers: SAME_ORIGIN })).json()) as { orderId: string }).orderId;
    await context.close();
  });

  for (const [locale, prefix] of [["fa", ""], ["en", "/en"]] as const) {
    for (const [device, viewport] of [["desktop", DESKTOP], ["phone", PHONE]] as const) {
      for (const scheme of ["light", "dark"] as const) {
        test(`axe: ${locale}, ${device}, ${scheme}: the paid card has no violations`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: scheme });
          await page.setViewportSize(viewport);
          await gotoHydrated(page, `${prefix}/checkout/result/${orderId}`);
          await expect(page.locator("[data-slot='checkout-result']")).toHaveAttribute("data-outcome", "paid");
          await page.locator("[data-slot='result-items'] summary").click();
          await page.waitForFunction(() => document.getAnimations().length === 0);
          expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        });
      }
    }
    test(`reduced motion: ${locale}: the tick appears drawn without animation, and axe is clean`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize(DESKTOP);
      await gotoHydrated(page, `${prefix}/checkout/result/${orderId}`);
      await expect(page.locator("[data-slot='result-icon']")).not.toHaveAttribute("data-animate", "true");
      await expect(page.locator("[data-slot='result-tick']")).not.toHaveAttribute("data-draw", "true");
      expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
      expect(await page.locator("[data-slot='result-tick']").evaluate((el) => getComputedStyle(el).strokeDashoffset)).toBe("0px");
      await expect(page.locator("[data-slot='result-live']")).toHaveText(locale === "en" ? "Order placed" : "سفارش ثبت شد");
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    });
  }

  test("the circle pops and the tick draws on arrival", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto(`/en/checkout/result/${orderId}`);
    await expect(page.locator("[data-slot='result-icon']")).toHaveAttribute("data-animate", "true");
    await expect(page.locator("[data-slot='result-tick']")).toHaveAttribute("data-draw", "true");
  });
});

for (const [locale, prefix] of [["fa", ""], ["en", "/en"]] as const) {
  for (const [device, viewport] of [["desktop", DESKTOP], ["phone", PHONE]] as const) {
    for (const scheme of ["light", "dark"] as const) {
      test(`axe: ${locale}, ${device}, ${scheme}: the checkout page has no violations`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await seedCart(page, [cartLine(0, 1, 120_000), cartLine(1, 2)]);
        await openCheckout(page, `${prefix}/checkout`);
        await quoted(page);
        await tick(page, "checkout-send-other");
        await page.locator("#checkout-discount-input").fill("NOPE-CODE");
        await page.locator("[data-slot='checkout-discount-apply']").click();
        await expect(page.locator("[data-slot='checkout-discount-error']")).toBeVisible();
        await page.waitForFunction(() => document.getAnimations().length === 0);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      });
    }
  }
}

for (const [locale, prefix] of [["fa", ""], ["en", "/en"]] as const) {
  test(`reduced motion: ${locale}: a valid code shows rings and no movement, and axe is clean`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize(DESKTOP);
    await seedCart(page, [cartLine(0, 2)]);
    await openCheckout(page, `${prefix}/checkout`);
    await quoted(page);
    await page.locator("#checkout-discount-input").fill(CODE);
    await page.locator("[data-slot='checkout-discount-apply']").click();
    const chip = page.locator("[data-slot='checkout-discount-chip']");
    await expect(chip).toBeVisible();
    await expect(chip).not.toHaveAttribute("data-popped", "true");
    await expect(chip).toHaveClass(/ring-2/);
    await expect(page.locator("[data-slot='checkout-total-row']")).toHaveClass(/ring-2/);
    await expect(total(page)).toHaveAttribute("data-value", "320000");
    await expect(page.locator("[data-slot='checkout-live']")).not.toBeEmpty();
    await page.waitForFunction(() => document.getAnimations().length === 0);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
