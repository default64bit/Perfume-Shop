import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { gotoHydrated } from "./support/page";
import { SHOP_MEDIA_ORIGIN, seedShopData, type ShopSeed } from "./support/shop-seed";
import { removeTestAccount, signInThroughApi } from "./support/profile-session";

// The cart page, the public checkout settings and the dropdown footer (checkout spec "Cart page" and
// "Public checkout settings"; matrix C1 and C2). Same data setup as shop-cart.spec.ts. The settings are
// one shared row: every test starts from a configured shop and the run restores the original values.
dotenv.config({ quiet: true });
const DATABASE_URL = process.env.LANDING_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#d8c9b8"/></svg>';
const SHOPPER_PHONE = "+989125550401";

test.skip(!DATABASE_URL, "LANDING_E2E_DATABASE_URL or DATABASE_URL is required to seed the shop data");
test.describe.configure({ mode: "default" });

let seed: ShopSeed;
let ids: string[] = [];
let pool: pg.Pool;
let original: Record<string, unknown> | undefined;

test.beforeAll(async () => {
  seed = await seedShopData(DATABASE_URL!, 5);
  pool = new pg.Pool({ connectionString: DATABASE_URL });
  ids = (await pool.query("SELECT id FROM perfumes WHERE slug = ANY($1) ORDER BY array_position($1::text[], slug)", [seed.slugs])).rows.map((r) => r.id as string);
  original = (await pool.query("SELECT delivery_fee_toman, free_delivery_threshold_toman, gift_wrap_fee_toman FROM shop_settings WHERE id = 1")).rows[0];
});
test.afterAll(async () => {
  await pool?.query("UPDATE shop_settings SET delivery_fee_toman = $1, free_delivery_threshold_toman = $2, gift_wrap_fee_toman = $3 WHERE id = 1", [original?.delivery_fee_toman ?? null, original?.free_delivery_threshold_toman ?? null, original?.gift_wrap_fee_toman ?? null]);
  await pool?.end();
  await seed?.cleanup();
  await removeTestAccount(SHOPPER_PHONE);
});
const configure = (fee: number | null, threshold: number | null) =>
  pool.query("UPDATE shop_settings SET delivery_fee_toman = $1, free_delivery_threshold_toman = $2, gift_wrap_fee_toman = NULL WHERE id = 1", [fee, threshold]);
test.beforeEach(async ({ context }) => {
  await configure(50_000, 1_000_000);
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
  await page.addInitScript((value) => localStorage.setItem("perfume-shop:cart:v1", value), JSON.stringify({ v: 1, savedAt: Date.now(), lines }));
}
const lines = (page: Page) => page.locator("[data-page='cart'] [data-slot='cart-line']");
const checkout = (page: Page) => page.locator("[data-page='cart'] [data-slot='cart-summary'] [data-slot='cart-checkout']");

test.describe("public checkout settings endpoint", () => {
  test("answers the settings with a 60 s shared cache, and nulls with a closed checkout when unconfigured", async ({ request }) => {
    const open = await request.get("/api/v1/public/checkout-settings");
    expect(open.status()).toBe(200);
    expect(open.headers()["cache-control"]).toContain("s-maxage=60");
    expect(await open.json()).toEqual({ checkoutAvailable: true, deliveryFeeToman: 50_000, freeDeliveryThresholdToman: 1_000_000, giftWrapFeeToman: null });
    await configure(null, null);
    expect(await (await request.get("/api/v1/public/checkout-settings")).json()).toEqual({ checkoutAvailable: false, deliveryFeeToman: null, freeDeliveryThresholdToman: null, giftWrapFeeToman: null });
  });
});

test.describe("cart page (desktop)", () => {
  test.use({ viewport: DESKTOP });

  test("shows the cart card and summary with the estimate, the note and the free-delivery hint", async ({ page }) => {
    await seedCart(page, [cartLine(0, 1), cartLine(1, 2)]);
    await gotoHydrated(page, "/en/cart");
    await expect(page).toHaveTitle(/Your cart/);
    expect(await page.locator("meta[name=robots]").getAttribute("content")).toBe("noindex");
    await expect(lines(page)).toHaveCount(2);
    // 150,000 + 2 x 155,000
    await expect(page.locator("[data-slot='cart-summary'] [data-slot='cart-subtotal']")).toHaveText("460,000 Toman");
    await expect(page.locator("[data-slot='cart-calculated-note']")).toHaveText("Delivery and discounts are calculated at checkout");
    await expect(page.locator("[data-slot='cart-free-delivery']")).toHaveText("Add 540,000 Toman more for free delivery");
    await expect(lines(page).nth(1).locator("[data-slot='cart-line-subtotal']")).toHaveText("310,000 Toman");
    await expect(checkout(page)).toBeEnabled();
    // The quantity control edits the cart and the estimate.
    await lines(page).first().locator("[data-slot='cart-increment']").click();
    await expect(page.locator("[data-slot='cart-summary'] [data-slot='cart-subtotal']")).toHaveText("610,000 Toman");
    await expect(page.locator("[data-slot='cart-free-delivery']")).toHaveText("Add 390,000 Toman more for free delivery");
  });

  test("an unavailable line is dimmed with its reason, blocks Checkout and is removable (C1)", async ({ page }) => {
    await seedCart(page, [cartLine(0, 1), cartLine(4, 2)]);
    await gotoHydrated(page, "/en/cart");
    const dimmed = lines(page).nth(1);
    await expect(dimmed).toHaveAttribute("data-purchasable", "false");
    await expect(dimmed.locator("[data-slot='cart-line-reason']")).toHaveText("Unavailable");
    await expect(page.locator("[data-slot='cart-summary'] [data-slot='cart-subtotal']")).toHaveText("150,000 Toman");
    await expect(checkout(page)).toBeDisabled();
    await expect(page.locator("[data-slot='cart-summary'] [data-slot='cart-checkout-reason']")).toHaveText("Remove the unavailable items to continue");
    await dimmed.locator("[data-slot='cart-remove']").click();
    await expect(lines(page)).toHaveCount(1);
    await expect(checkout(page)).toBeEnabled();
  });

  test("a closed checkout disables Checkout in the page and the dropdown and keeps the cart (C2)", async ({ page }) => {
    await configure(null, null);
    await seedCart(page, [cartLine(0, 1)]);
    await gotoHydrated(page, "/en/cart");
    await expect(checkout(page)).toBeDisabled();
    await expect(page.locator("[data-slot='cart-summary'] [data-slot='cart-checkout-reason']")).toHaveText("Ordering is temporarily unavailable. Your cart is saved.");
    await expect(page.locator("[data-slot='cart-free-delivery']")).toHaveCount(0);
    const footer = page.locator("[data-slot='cart-popover-panel'] [data-slot='cart-footer']");
    await expect(async () => {
      if (!(await footer.isVisible())) await page.getByRole("button", { name: /^Cart/ }).first().click();
      await expect(footer).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });
    await expect(footer.locator("[data-slot='cart-checkout']")).toBeDisabled();
    await expect(footer.locator("[data-slot='cart-checkout-reason']")).toHaveText("Ordering is temporarily unavailable. Your cart is saved.");
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("perfume-shop:cart:v1")!).lines.length)).toBe(1);
  });

  test("a guest pressing Checkout gets the sign-in dialog and the cart never changes", async ({ page }) => {
    await seedCart(page, [cartLine(0, 2)]);
    await gotoHydrated(page, "/en/cart");
    await checkout(page).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page).toHaveURL(/\/en\/cart$/);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("perfume-shop:cart:v1")!).lines[0].quantity)).toBe(2);
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("sign-in-intent")!).kind)).toBe("checkout");
  });

  test("a signed-in shopper pressing Checkout goes to /checkout with the cart intact", async ({ page }) => {
    await seedCart(page, [cartLine(0, 2)]);
    await page.goto("/api/health/live");
    await signInThroughApi(page, SHOPPER_PHONE);
    await gotoHydrated(page, "/en/cart");
    await checkout(page).click();
    await expect(page).toHaveURL(/\/en\/checkout$/);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("perfume-shop:cart:v1")!).lines[0].quantity)).toBe(2);
  });

  test("the dropdown footer has View cart and Checkout", async ({ page }) => {
    await seedCart(page, [cartLine(0, 1)]);
    await gotoHydrated(page, "/en");
    const footer = page.locator("[data-slot='cart-popover-panel'] [data-slot='cart-footer']");
    await expect(async () => {
      if (!(await footer.isVisible())) await page.getByRole("button", { name: /^Cart/ }).first().click();
      await expect(footer).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });
    await expect(footer.locator("[data-slot='cart-checkout']")).toBeEnabled();
    await footer.locator("[data-slot='cart-view']").click();
    await expect(page).toHaveURL(/\/en\/cart$/);
    await expect(lines(page)).toHaveCount(1);
  });

  test("an empty cart shows the empty state with Browse the shop", async ({ page }) => {
    await gotoHydrated(page, "/en/cart");
    const empty = page.locator("[data-slot='cart-page-empty']");
    await expect(empty).toBeVisible();
    await empty.getByRole("link", { name: "Browse the shop" }).click();
    await expect(page).toHaveURL(/\/en\/shop$/);
  });
});

test.describe("cart page (phone)", () => {
  test.use({ viewport: PHONE });

  test("has one column with a sticky bar carrying the subtotal and Checkout above the tab bar", async ({ page }) => {
    await seedCart(page, [cartLine(0, 1), cartLine(4, 1)]);
    await gotoHydrated(page, "/en/cart");
    const bar = page.locator("[data-slot='cart-sticky-bar']");
    await expect(bar.locator("[data-slot='cart-bar-subtotal']")).toHaveText("150,000 Toman");
    await expect(bar.locator("[data-slot='cart-checkout']")).toBeDisabled();
    await expect(bar.locator("[data-slot='cart-checkout-reason']")).toHaveText("Remove the unavailable items to continue");
    // The summary card's own button is hidden below lg so the page has one Checkout.
    await expect(page.locator("[data-slot='cart-summary'] [data-slot='cart-checkout']")).toBeHidden();
    const barBox = (await bar.boundingBox())!;
    const tabBox = (await page.locator("[data-slot='mobile-tab-bar']").boundingBox())!;
    expect(barBox.y + barBox.height).toBeLessThanOrEqual(tabBox.y);
    const cardBox = (await page.locator("[data-slot='cart-card']").boundingBox())!;
    const summaryBox = (await page.locator("[data-slot='cart-summary']").boundingBox())!;
    expect(summaryBox.y).toBeGreaterThan(cardBox.y + cardBox.height - 1);
  });

  test("never scrolls sideways, even with a long perfume name, and the footer clears both bars", async ({ page }) => {
    const long = { fa: "عطری با نامی بسیار بسیار طولانی که در یک خط جا نمی‌شود", en: "A perfume with a very very long name that cannot fit on one line" };
    await seedCart(page, [{ ...cartLine(0, 1), name: long }, cartLine(1, 2)]);
    await gotoHydrated(page, "/en/cart");
    await expect(lines(page)).toHaveCount(2);
    const widths = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(widths[0]).toBeLessThanOrEqual(widths[1]);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const settings = (await page.locator("[data-slot='site-footer']").getByRole("group").last().boundingBox())!;
    const barBox = (await page.locator("[data-slot='cart-sticky-bar']").boundingBox())!;
    expect(settings.y + settings.height).toBeLessThanOrEqual(barBox.y);
  });
});

for (const [locale, prefix] of [["fa", ""], ["en", "/en"]] as const) {
  for (const [device, viewport] of [["desktop", DESKTOP], ["phone", PHONE]] as const) {
    for (const scheme of ["light", "dark"] as const) {
      test(`axe: ${locale}, ${device}, ${scheme}: the cart page has no violations`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await seedCart(page, [cartLine(0, 1, 120_000), cartLine(1, 5), cartLine(4, 1)]);
        await gotoHydrated(page, `${prefix}/cart`);
        await expect(lines(page)).toHaveCount(3);
        await expect(page.locator("[data-slot='cart-price-changed']")).toBeVisible();
        await page.waitForFunction(() => document.getAnimations().length === 0);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      });
    }
  }
  test(`axe: ${locale}: the empty cart page has no violations`, async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await gotoHydrated(page, `${prefix}/cart`);
    await expect(page.locator("[data-slot='cart-page-empty']")).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
