import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import dotenv from "dotenv";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { gotoHydrated } from "./support/page";
import { SHOP_MEDIA_ORIGIN, seedShopData, type ShopSeed } from "./support/shop-seed";

// Shop-page slice 16: the header cart dropdown, the phone Cart drawer and the availability check.
// Same setup as shop.spec.ts. The cart is seeded straight into localStorage (adding comes with slice 17).
dotenv.config({ quiet: true });
const DATABASE_URL = process.env.LANDING_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#d8c9b8"/></svg>';

test.skip(!DATABASE_URL, "LANDING_E2E_DATABASE_URL or DATABASE_URL is required to seed the shop data");
test.describe.configure({ mode: "default" });

let seed: ShopSeed;
let ids: string[] = [];
test.beforeAll(async () => {
  seed = await seedShopData(DATABASE_URL!, 5);
  const pg = (await import("pg")).default;
  const pool = new pg.Pool({ connectionString: DATABASE_URL });
  ids = (await pool.query("SELECT id FROM perfumes WHERE slug = ANY($1) ORDER BY array_position($1::text[], slug)", [seed.slugs])).rows.map((r) => r.id as string);
  await pool.end();
});
test.afterAll(async () => {
  await seed?.cleanup();
});
test.beforeEach(async ({ context }) => {
  await context.route(`${SHOP_MEDIA_ORIGIN}/**`, (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
});

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
// The seed's one enabled size is 7776 ml; prices are 150,000 + 5,000 per index.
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
const trigger = (page: Page) => page.getByRole("button", { name: /^(Cart|سبد خرید)/ }).first();
/**
 * Opens the cart, retrying the click: a dev server can still reload the page once while it optimises
 * dependencies, which would close a popover opened just before.
 */
async function openCart(page: Page, device: "desktop" | "phone" = "desktop") {
  const panel = page.locator(device === "desktop" ? "[data-slot='cart-popover-panel']" : "[data-slot='cart-drawer']");
  await expect(async () => {
    if (!(await panel.isVisible())) await (device === "desktop" ? trigger(page) : page.locator("[data-slot='cart-tab']")).click();
    await expect(panel).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
}
const lines = (page: Page) => page.locator("[data-slot='cart-line']");

test.describe("header cart dropdown (desktop)", () => {
  test.use({ viewport: DESKTOP });

  test("shows the badge, opens with the lines, edits quantities and persists the change", async ({ page }) => {
    await seedCart(page, [cartLine(0, 1), cartLine(1, 2)]);
    await gotoHydrated(page, "/en");
    await expect(page.locator("[data-slot='cart-badge']").first()).toHaveText("3");
    await openCart(page);
    await expect(page.locator("[data-slot='cart-count']")).toHaveText("3 bottles");
    await expect(lines(page)).toHaveCount(2);
    // 150,000 + 2 x 155,000
    await expect(page.locator("[data-slot='cart-subtotal']")).toHaveText("460,000 Toman");
    await page.locator("[data-slot='cart-increment']").first().click();
    await expect(page.locator("[data-slot='cart-subtotal']")).toHaveText("610,000 Toman");
    await expect(page.locator("[data-slot='cart-badge']").first()).toHaveText("4");
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("perfume-shop:cart:v1")!).lines[0].quantity)).toBe(2);
    // A trash at 1 removes the line.
    await page.locator("[data-slot='cart-line']").nth(1).locator("[data-slot='cart-decrement']").click();
    await page.locator("[data-slot='cart-line']").nth(1).locator("[data-slot='cart-decrement']").click();
    await expect(lines(page)).toHaveCount(1);
  });

  test("dims an unavailable line, excludes it from the subtotal and keeps only a trash", async ({ page }) => {
    // Index 4 is the seed's unavailable perfume.
    await seedCart(page, [cartLine(0, 1), cartLine(4, 2)]);
    await gotoHydrated(page, "/en");
    await openCart(page);
    const dimmed = lines(page).nth(1);
    await expect(dimmed.locator("[data-slot='cart-line-reason']")).toHaveText("Unavailable");
    await expect(dimmed.locator("[data-slot='cart-increment']")).toHaveCount(0);
    await expect(page.locator("[data-slot='cart-subtotal']")).toHaveText("150,000 Toman");
    await dimmed.locator("[data-slot='cart-remove']").click();
    await expect(lines(page)).toHaveCount(1);
  });

  test("shows the current price with 'Price changed' and leaves the stored price alone", async ({ page }) => {
    await seedCart(page, [cartLine(0, 1, 120_000)]);
    await gotoHydrated(page, "/en");
    await openCart(page);
    await expect(page.locator("[data-slot='cart-line-price']")).toHaveText("150,000 Toman");
    await expect(page.locator("[data-slot='cart-price-changed']")).toHaveText("Price changed");
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("perfume-shop:cart:v1")!).lines[0].unitPriceToman)).toBe(120_000);
  });

  test("keeps the stored lines with a quiet note when the check fails", async ({ page }) => {
    await page.route("**/api/v1/catalog/cart-check*", (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
    await seedCart(page, [cartLine(0, 2, 120_000)]);
    await gotoHydrated(page, "/en");
    await openCart(page);
    await expect(page.locator("[data-slot='cart-check-failed']")).toContainText("Couldn't check availability.");
    await expect(page.locator("[data-slot='cart-line-price']")).toHaveText("120,000 Toman");
    await expect(page.locator("[data-slot='cart-subtotal']")).toHaveText("240,000 Toman");
  });

  test("checks once per 30 seconds: reopening reuses the result", async ({ page }) => {
    let requests = 0;
    await page.route("**/api/v1/catalog/cart-check*", (route) => {
      requests += 1;
      return route.continue();
    });
    await seedCart(page, [cartLine(0, 1)]);
    await gotoHydrated(page, "/en");
    await openCart(page);
    await expect(lines(page)).toHaveCount(1);
    await page.keyboard.press("Escape");
    await trigger(page).click();
    await expect(lines(page)).toHaveCount(1);
    expect(requests).toBe(1);
  });

  test("an empty cart shows the empty state and no badge", async ({ page }) => {
    await gotoHydrated(page, "/en");
    await expect(page.locator("[data-slot='cart-badge']")).toHaveCount(0);
    await openCart(page);
    await expect(page.locator("[data-slot='cart-empty']")).toBeVisible();
  });

  test("the availability endpoint is rate limited per IP and never cacheable", async ({ playwright }) => {
    // Its own client address, so the limit it exhausts is not shared with other tests or earlier runs.
    const request = await playwright.request.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000", extraHTTPHeaders: { "x-forwarded-for": `203.0.113.${Math.floor(Math.random() * 250)}` } });
    const url = `/api/v1/catalog/cart-check?lines=${ids[0]}:${SIZE}`;
    const first = await request.get(url);
    expect(first.status()).toBe(200);
    expect(first.headers()["cache-control"]).toContain("no-store");
    expect((await first.json()).lines[0]).toMatchObject({ status: "ok", priceToman: 150_000 });
    expect((await request.get("/api/v1/catalog/cart-check?lines=nope")).status()).toBe(400);
    let limited = false;
    for (let i = 0; i < 80 && !limited; i += 1) limited = (await request.get(url)).status() === 429;
    expect(limited).toBe(true);
    await request.dispose();
  });
});

test.describe("phone cart drawer", () => {
  test.use({ viewport: PHONE });

  test("the Cart tab opens a drawer with the same content and no navigation", async ({ page }) => {
    await seedCart(page, [cartLine(0, 2)]);
    await gotoHydrated(page, `/en/shop?occasion=${randomUUID()}`);
    const tab = page.locator("[data-slot='cart-tab']");
    await expect(tab.locator("[data-slot='cart-badge']")).toHaveText("2");
    await openCart(page, "phone");
    const drawer = page.getByRole("dialog", { name: "Your cart" });
    await expect(drawer).toBeVisible();
    await expect(drawer.locator("[data-slot='cart-line']")).toHaveCount(1);
    await expect(page).toHaveURL(/\/en\/shop$/);
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(tab).toBeFocused();
  });
});

for (const [locale, prefix] of [["fa", ""], ["en", "/en"]] as const) {
  for (const [device, viewport] of [["desktop", DESKTOP], ["phone", PHONE]] as const) {
    for (const scheme of ["light", "dark"] as const) {
      test(`axe: ${locale}, ${device}, ${scheme}: the open cart has no violations`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await seedCart(page, [cartLine(0, 1, 120_000), cartLine(1, 5), cartLine(4, 1)]);
        await gotoHydrated(page, `${prefix}/shop?occasion=${randomUUID()}`);
        await openCart(page, device);
        await expect(page.locator("[data-slot='cart-line']")).toHaveCount(3);
        await expect(page.locator("[data-slot='cart-price-changed']")).toBeVisible();
        await page.waitForFunction(() => document.getAnimations().length === 0);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      });
    }
  }
}
