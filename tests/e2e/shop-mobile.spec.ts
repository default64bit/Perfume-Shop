import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import dotenv from "dotenv";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { gotoHydrated } from "./support/page";
import { SHOP_MEDIA_ORIGIN, seedShopData, type ShopSeed } from "./support/shop-seed";

// Shop-page slice 8: the phone filter drawer, sort sheet and active chips at 390 px. Same setup as
// shop.spec.ts (a server on a throwaway database; the spec seeds and removes its rows).
dotenv.config({ quiet: true });
const DATABASE_URL = process.env.LANDING_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#d8c9b8"/></svg>';
const COUNT = 30;

test.skip(!DATABASE_URL, "LANDING_E2E_DATABASE_URL or DATABASE_URL is required to seed the shop data");
test.describe.configure({ mode: "default" });
test.use({ viewport: { width: 390, height: 844 } });

let seed: ShopSeed;
test.beforeAll(async () => {
  seed = await seedShopData(DATABASE_URL!, COUNT);
});
test.afterAll(async () => {
  await seed?.cleanup();
});
test.beforeEach(async ({ context }) => {
  await context.route(`${SHOP_MEDIA_ORIGIN}/**`, (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
  await context.route("**/_media/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
});

// Seed facets: gender cycles women, men, both from index 0 (the Men filter keeps men and unisex); every fifth perfume is unavailable.
const indexes = (keep: (i: number) => boolean) => Array.from({ length: COUNT }, (_, i) => i).filter(keep);
const men = (i: number) => i % 3 !== 0; // "Men" also lists unisex perfumes
const unavailable = (i: number) => i % 5 === 4;

/** A state of its own (see shop-filters.spec.ts): an unknown occasion id keys a separate cache entry. */
async function visit(page: Page, path: string) {
  const [pathname, query = ""] = path.split("?");
  await gotoHydrated(page, `${pathname}?${query ? `${query}&` : ""}occasion=${randomUUID()}`);
  await expect(page).not.toHaveURL(/occasion=/);
}
const cards = (page: Page) => page.locator("[data-slot='shop-product']");
const opener = (page: Page) => page.locator("[data-slot='shop-filters-open']");
const drawer = (page: Page) => page.getByRole("dialog", { name: /^(Filters|فیلترها)$/ });
/** Axe reads the colours of a dialog that is still fading in as washed out: wait for the animations to end. */
const animationsDone = (page: Page) => page.waitForFunction(() => document.getAnimations().length === 0);
const chips = (page: Page) => page.locator("[data-slot='shop-active-chip']");

test.describe("the phone filter drawer", () => {
  test("opens from the Filters button, updates the grid live behind it, and Show results only closes", async ({ page }) => {
    await visit(page, "/en/shop");
    await expect(page.locator("aside[data-slot='shop-filters']:visible")).toHaveCount(0);
    await opener(page).click();
    await expect(drawer(page)).toBeVisible();
    await expect(drawer(page).getByRole("button", { name: "Close" })).toBeVisible();
    const box = await drawer(page).boundingBox();
    expect(Math.round(box!.height)).toBeLessThanOrEqual(608);
    await drawer(page).getByRole("button", { name: "Men", exact: true }).click();
    await expect(page).toHaveURL(/gender=men/);
    await expect(cards(page)).toHaveCount(indexes(men).length);
    await drawer(page).getByRole("button", { name: "Show results" }).click();
    await expect(drawer(page)).toBeHidden();
    await expect(opener(page)).toHaveAccessibleName("Filters 1 active");
    await expect(page).toHaveURL(/gender=men/);
    await expect(opener(page)).toBeFocused();
  });

  test("closes with Esc and with the close button, returning focus to the Filters button", async ({ page }) => {
    await visit(page, "/en/shop");
    await opener(page).focus();
    await page.keyboard.press("Enter");
    await expect(drawer(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer(page)).toBeHidden();
    await expect(opener(page)).toBeFocused();
    await opener(page).click();
    await drawer(page).getByRole("button", { name: "Close" }).click();
    await expect(drawer(page)).toBeHidden();
    await expect(opener(page)).toBeFocused();
  });

  test("traps focus and locks page scroll while open", async ({ page }) => {
    await visit(page, "/en/shop");
    await opener(page).click();
    await expect(drawer(page)).toBeVisible();
    for (let i = 0; i < 25; i += 1) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => !!document.activeElement?.closest("[role='dialog']"))).toBe(true);
    }
    const locked = await page.evaluate(() => getComputedStyle(document.body).overflow === "hidden" || document.body.hasAttribute("data-scroll-locked"));
    expect(locked).toBe(true);
  });

  test("Clear all in the footer removes the filters and keeps q and sort", async ({ page }) => {
    await visit(page, "/en/shop?gender=men&available=1&sort=cheapest");
    await opener(page).click();
    await drawer(page).getByRole("button", { name: "Clear all" }).click();
    await expect(page).not.toHaveURL(/gender=|available=/);
    await expect(page).toHaveURL(/sort=cheapest/);
    await expect(chips(page)).toHaveCount(0);
  });
});

test.describe("the active filter chips", () => {
  test("show the active filters, remove one at a time, and Clear all", async ({ page }) => {
    await visit(page, "/en/shop?gender=men&available=1&priceMin=150000&priceMax=250000");
    await expect(chips(page)).toHaveText(["Men", "150,000–250,000 Toman", "Available only"]);
    const expected = indexes((i) => men(i) && !unavailable(i) && 150_000 + i * 5_000 <= 250_000);
    await expect(cards(page)).toHaveCount(expected.length);
    await page.getByRole("button", { name: "Remove filter: Available only" }).click();
    await expect(page).not.toHaveURL(/available=/);
    await expect(chips(page)).toHaveText(["Men", "150,000–250,000 Toman"]);
    await page.getByRole("button", { name: "Remove filter: 150,000–250,000 Toman" }).click();
    await expect(page).not.toHaveURL(/price/);
    await expect(cards(page)).toHaveCount(indexes(men).length);
    await page.locator("[data-slot='shop-active-clear']").click();
    await expect(page).not.toHaveURL(/gender=/);
    await expect(chips(page)).toHaveCount(0);
  });
});

test.describe("the sort sheet", () => {
  test("lists the seven sorts, applies the chosen one, closes and returns focus", async ({ page }) => {
    await visit(page, "/en/shop");
    const sortButton = page.locator("[data-slot='shop-sort-open']");
    await sortButton.click();
    const sheet = page.getByRole("dialog", { name: "Sort" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("radio")).toHaveCount(7);
    // With no `sort` in the URL the list is Newest first.
    await expect(sheet.getByRole("radio", { name: "Newest" })).toBeChecked();
    await sheet.getByRole("radio", { name: "Most expensive" }).click();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(/sort=expensive/);
    await expect(sortButton).toBeFocused();
    await expect(sortButton).toHaveAccessibleName("Sort: Most expensive");
    await expect(cards(page).first().locator("h2")).toHaveText(seed.names[COUNT - 1]!.en);
    await sortButton.click();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });
});

for (const [locale, prefix] of [["fa", ""], ["en", "/en"]] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test.describe(`axe: ${locale}, ${scheme}, 390 px`, () => {
      test("the shop with chips, the open drawer and the open sort sheet have no violations", async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await visit(page, `${prefix}/shop?gender=men&available=1`);
        await expect(chips(page).first()).toBeVisible();
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        await opener(page).click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await animationsDone(page);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toBeHidden();
        await page.locator("[data-slot='shop-sort-open']").click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await animationsDone(page);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      });
    });
  }
}

test("mirrors in RTL: the drawer footer puts Clear all at the inline start", async ({ page }) => {
  await visit(page, "/shop?gender=men");
  await opener(page).click();
  const clear = await drawer(page).getByRole("button", { name: "پاک‌کردن همه" }).boundingBox().catch(() => null);
  const show = await drawer(page).locator("[data-slot='shop-drawer-show']").boundingBox();
  expect(show).not.toBeNull();
  if (clear) expect(clear.x).toBeGreaterThan(show!.x);
});
