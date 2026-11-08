import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { gotoHydrated } from "./support/page";
import { SHOP_MEDIA_ORIGIN, seedShopData, type ShopSeed } from "./support/shop-seed";

// The shop opened on one Promotion (promotions spec "Catalog prices, filter, and cursor"): a live filter
// lists the targeted perfumes with a clearable chip and stays out of the index; a link to a Promotion that is
// no longer available shows the full shop, rewrites the address and explains why in a dismissible notice.
dotenv.config({ quiet: true });
const DATABASE_URL = process.env.LANDING_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#d8c9b8"/></svg>';
const COUNT = 30;
const TAG = `e2eshoppromo${Date.now()}`;

test.skip(!DATABASE_URL, "LANDING_E2E_DATABASE_URL or DATABASE_URL is required to seed the shop data");
test.describe.configure({ mode: "default" });

let seed: ShopSeed;
let pool: pg.Pool;
const ids: Record<string, string> = {};
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];
const HOUR = 3_600_000;

async function addPromotion(key: string, window: [number, number], over: { enabled?: boolean } = {}) {
  const [row] = await q(
    "INSERT INTO promotions (title_fa, title_en, percentage, starts_at, ends_at, enabled, target_kind) VALUES ($1, $2, 20, $3, $4, $5, 'brand') RETURNING id",
    [`${TAG}-فا-${key}`, `${TAG}-${key}`, new Date(Date.now() + window[0] * HOUR), new Date(Date.now() + window[1] * HOUR), over.enabled ?? true],
  );
  const id = row!.id as string;
  const [brand] = await q("SELECT id FROM brands WHERE name_en = $1", [seed.brands[0]!.en]);
  await q("INSERT INTO promotion_targets (promotion_id, target_kind, brand_id) VALUES ($1, 'brand', $2)", [id, brand!.id]);
  ids[key] = id;
}

test.beforeAll(async () => {
  seed = await seedShopData(DATABASE_URL!, COUNT);
  pool = new pg.Pool({ connectionString: DATABASE_URL });
  await addPromotion("LIVE", [-1, 24]);
  await addPromotion("ENDED", [-48, -24]);
  await addPromotion("SOON", [24, 48]);
  await addPromotion("OFF", [-1, 24], { enabled: false });
});
test.afterAll(async () => {
  await q("DELETE FROM promotions WHERE title_en LIKE $1", [`${TAG}%`]).catch(() => undefined);
  await pool?.end();
  await seed?.cleanup();
});
test.beforeEach(async ({ context }) => {
  await context.route(`${SHOP_MEDIA_ORIGIN}/**`, (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
  await context.route("**/_media/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
});

const cards = (page: Page) => page.locator("[data-slot='shop-product']");
const chip = (page: Page) => page.locator("[data-slot='shop-promotion-chip']");
const notice = (page: Page) => page.locator("[data-slot='shop-promotion-notice']");
// The seed gives brand 1 to the even-indexed perfumes: 15 of the 30.
const EVEN = COUNT / 2;

test("a live Promotion lists only its targets, shows a chip in the shopper's language and stays out of the index", async ({ page }) => {
  await gotoHydrated(page, `/en/shop?promotion=${ids.LIVE}`);
  await expect(cards(page)).toHaveCount(EVEN);
  await expect(chip(page)).toHaveText(`Promotion: ${TAG}-LIVE`);
  await expect(notice(page)).toHaveCount(0);
  await expect(page.locator("meta[name='robots']")).toHaveAttribute("content", /noindex/);
  await expect(page.locator("link[rel='canonical']")).toHaveAttribute("href", /\/en\/shop$/);
  // The filter panel has no Promotion control: only the chip names it.
  await expect(page.locator("aside[data-slot='shop-filters']")).not.toContainText("Promotion");
});

test("the Persian shop shows the Persian title", async ({ page }) => {
  await gotoHydrated(page, `/shop?promotion=${ids.LIVE}`);
  await expect(chip(page)).toHaveText(`پیشنهاد: ${TAG}-فا-LIVE`);
});

test("the chip clears only the Promotion and keeps the other filters", async ({ page }) => {
  await gotoHydrated(page, `/en/shop?gender=women&promotion=${ids.LIVE}`);
  const filtered = await cards(page).count();
  expect(filtered).toBeGreaterThan(0);
  expect(filtered).toBeLessThan(EVEN);
  await chip(page).click();
  await expect(page).not.toHaveURL(/promotion=/);
  await expect(page).toHaveURL(/gender=women/);
  await expect(chip(page)).toHaveCount(0);
  await expect.poll(() => cards(page).count()).toBeGreaterThan(filtered);
});

test("Clear all removes the Promotion together with the other filters", async ({ page }) => {
  await gotoHydrated(page, `/en/shop?gender=women&promotion=${ids.LIVE}`);
  await expect(chip(page)).toBeVisible();
  await page.locator("[data-slot='shop-filters-clear']").click();
  await expect(page).not.toHaveURL(/promotion=|gender=/);
  await expect(chip(page)).toHaveCount(0);
});

for (const key of ["ENDED", "SOON", "OFF"] as const) {
  test(`a ${key} Promotion shows the full shop, rewrites the address and explains why until dismissed`, async ({ page }) => {
    await gotoHydrated(page, `/en/shop?promotion=${ids[key]}`);
    await expect(page).not.toHaveURL(/promotion=/);
    await expect(cards(page).first()).toBeVisible();
    await expect(chip(page)).toHaveCount(0);
    await expect(notice(page)).toContainText("This offer has ended or is not available. All perfumes are shown.");
    await page.locator("[data-slot='shop-promotion-notice-dismiss']").click();
    await expect(notice(page)).toHaveCount(0);
  });
}

test("an unknown id gets the same notice and a malformed id is ignored without one", async ({ page }) => {
  await gotoHydrated(page, "/en/shop?promotion=0190a000-0000-7000-8000-000000000001");
  await expect(page).not.toHaveURL(/promotion=/);
  await expect(notice(page)).toBeVisible();
  await gotoHydrated(page, "/en/shop?promotion=not-a-uuid");
  await expect(notice(page)).toHaveCount(0);
  await expect(chip(page)).toHaveCount(0);
  await expect(cards(page).first()).toBeVisible();
});
