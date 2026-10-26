import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { openSignedIn, removeTestAccount } from "./support/profile-session";
import { seedShopData, type ShopSeed } from "./support/shop-seed";

// Profile slice 20: the Favorites page. Needs the dev server with NUXT_SMS_PROVIDER=mock; the spec
// seeds its own perfumes through the shop seed, signs in through the API, seeds the account's
// favorites straight into the database and removes all of it afterwards.
dotenv.config({ quiet: true });
const DATABASE_URL = process.env.LANDING_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const PHONE = "+989125550261";
const DESKTOP = { width: 1440, height: 900 };
const PHONE_VIEW = { width: 390, height: 844 };
const COUNT = 25;

test.skip(!DATABASE_URL, "DATABASE_URL is required to seed the favorites");
test.describe.configure({ mode: "serial" });

let seed: ShopSeed;
test.beforeAll(async () => {
  seed = await seedShopData(DATABASE_URL!, COUNT);
});
test.afterAll(async () => {
  await removeTestAccount(PHONE);
  await seed?.cleanup();
});
test.beforeEach(() => removeTestAccount(PHONE));

const prefixOf = (locale: "fa" | "en") => (locale === "en" ? "/en" : "");
const toLocale = (text: string, locale: "fa" | "en") => (locale === "en" ? text : text.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!).replaceAll(",", "٬"));
const axe = (page: Page) => new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
const rows = (page: Page) => page.locator('[data-slot="favorite-row"]');
const nameOf = (index: number, locale: "fa" | "en") => seed.names[index]![locale];

/** Favorites the first `count` seeded perfumes, newest first (index 0 is the newest favorite). */
async function seedFavorites(count: number) {
  const pool = new pg.Pool({ connectionString: DATABASE_URL });
  try {
    const userId = (await pool.query("SELECT id FROM users WHERE phone_e164 = $1", [PHONE])).rows[0]!.id as string;
    for (let index = 0; index < count; index += 1) {
      await pool.query("INSERT INTO favorites (user_id, perfume_id, created_at) SELECT $1, id, now() - ($3 || ' minutes')::interval FROM perfumes WHERE slug = $2", [userId, seed.slugs[index], String(index + 1)]);
    }
  } finally {
    await pool.end();
  }
}
async function setStatus(slug: string, status: "archived" | "published") {
  const pool = new pg.Pool({ connectionString: DATABASE_URL });
  try {
    await pool.query("UPDATE perfumes SET status = $2 WHERE slug = $1", [slug, status]);
  } finally {
    await pool.end();
  }
}
async function open(page: Page, locale: "fa" | "en", count: number) {
  await openSignedIn(page, PHONE, `${prefixOf(locale)}/profile`);
  await seedFavorites(count);
  await page.goto(`${prefixOf(locale)}/profile/favorites`);
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
  await expect(page.locator('[data-slot="profile-nav"]')).toHaveCount(1);
}

for (const locale of ["en", "fa"] as const) {
  for (const [name, viewport] of [["1440 px", DESKTOP], ["390 px", PHONE_VIEW]] as const) {
    test.describe(`Favorites at ${name} (${locale})`, () => {
      test.beforeEach(async ({ page }) => {
        await page.setViewportSize(viewport);
      });

      test("lists the favorites newest first with name, From price and one link each, and has no axe violations", async ({ page }) => {
        await open(page, locale, 3);
        await expect(rows(page)).toHaveCount(3);
        await expect(rows(page).first().locator('[data-slot="favorite-link"]')).toHaveText(nameOf(0, locale));
        await expect(rows(page).first().locator('[data-slot="favorite-link"]')).toHaveAttribute("href", `${prefixOf(locale)}/perfume/${seed.slugs[0]}`);
        await expect(rows(page).first().locator('[data-slot="favorite-price"]')).toContainText(toLocale("150,000", locale));
        await expect(rows(page).first().locator("a")).toHaveCount(1);
        const box = await rows(page).first().locator('[data-slot="favorite-photo"]').boundingBox();
        expect(box?.width).toBeCloseTo(64, 0);
        expect(box?.height).toBeCloseTo(72, 0);
        expect((await axe(page)).violations).toEqual([]);
      });

      test("opens the dedicated perfume page from the photo or the name", async ({ page }) => {
        await open(page, locale, 2);
        // The stretched link covers the photo, so a real click on the photo lands on the link (Playwright's own interception check would refuse it).
        await rows(page).first().locator('[data-slot="favorite-photo"]').click({ position: { x: 20, y: 20 }, force: true });
        await page.waitForURL(new RegExp(`/perfume/${seed.slugs[0]}$`));
      });

      test("removes at once, moves focus to the next row, and the heart elsewhere is off after a reload", async ({ page }) => {
        await open(page, locale, 3);
        await rows(page).first().locator('[data-slot="favorite-remove"]').focus();
        await page.keyboard.press("Enter");
        await expect(rows(page)).toHaveCount(2);
        await expect(rows(page).first().locator('[data-slot="favorite-link"]')).toHaveText(nameOf(1, locale));
        await expect(rows(page).first().locator('[data-slot="favorite-remove"]')).toBeFocused();
        await page.reload();
        await expect(rows(page)).toHaveCount(2);
        // The shop's heart for it is off.
        await page.goto(`${prefixOf(locale)}/shop`);
        await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
        const heart = page.locator('[data-slot="shop-product"]').first().locator('[data-slot="favorite"]');
        await expect(heart).toHaveAttribute("aria-pressed", "false");
      });

      test("moves focus to the heading and shows the empty state with Browse the shop when the last one is removed", async ({ page }) => {
        await open(page, locale, 1);
        await rows(page).first().locator('[data-slot="favorite-remove"]').click();
        await expect(page.locator('[data-slot="empty-state"]')).toBeVisible();
        await expect(page.locator("h1")).toBeFocused();
        await expect(page.locator('[data-slot="favorites-browse"]')).toHaveAttribute("href", `${prefixOf(locale)}/shop`);
        expect((await axe(page)).violations).toEqual([]);
        await page.locator('[data-slot="favorites-browse"]').click();
        await page.waitForURL(new RegExp(`${prefixOf(locale)}/shop`));
      });

      test("shows the empty state for an account with no favorites", async ({ page }) => {
        await open(page, locale, 0);
        await expect(page.locator('[data-slot="empty-state"]')).toBeVisible();
        await expect(rows(page)).toHaveCount(0);
        expect((await axe(page)).violations).toEqual([]);
      });

      test("lists 20, then all 25 with Show more", async ({ page }) => {
        await open(page, locale, COUNT);
        await expect(rows(page)).toHaveCount(20);
        await page.locator('[data-slot="favorites-show-more"]').click();
        await expect(rows(page)).toHaveCount(25);
        await expect(page.locator('[data-slot="favorites-show-more"]')).toHaveCount(0);
        const ids = await rows(page).evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-perfume-id")));
        expect(new Set(ids).size).toBe(25);
        expect((await axe(page)).violations).toEqual([]);
      });

      test("shows an unavailable perfume linked with the red label and an archived one dimmed and unlinked", async ({ page }) => {
        // Seed index 4 is marked unavailable; archive index 1.
        await setStatus(seed.slugs[1]!, "archived");
        try {
          await open(page, locale, 5);
          const unavailable = rows(page).nth(4);
          await expect(unavailable).toHaveAttribute("data-state", "unavailable");
          await expect(unavailable.locator('[data-slot="favorite-link"]')).toHaveCount(1);
          await expect(unavailable.locator('[data-slot="favorite-unavailable"]')).toBeVisible();
          const archived = rows(page).nth(1);
          await expect(archived).toHaveAttribute("data-state", "archived");
          await expect(archived.locator("a")).toHaveCount(0);
          await expect(archived.locator('[data-slot="favorite-name"]')).toHaveText(nameOf(1, locale));
          await expect(archived.locator('[data-slot="favorite-archived"]')).toBeVisible();
          await expect(archived.locator('[data-slot="favorite-remove"]')).toBeVisible();
          expect((await axe(page)).violations).toEqual([]);
          // Archived rows stay removable.
          await archived.locator('[data-slot="favorite-remove"]').click();
          await expect(rows(page)).toHaveCount(4);
        } finally {
          await setStatus(seed.slugs[1]!, "published");
        }
      });
    });
  }
}

test.describe("Favorites in dark mode", () => {
  test.use({ colorScheme: "dark" });

  test("has no axe violations, contrast included, with normal, unavailable and archived rows", async ({ page }) => {
    await setStatus(seed.slugs[1]!, "archived");
    try {
      await page.setViewportSize(DESKTOP);
      await open(page, "en", 5);
      await expect(page.locator("html")).toHaveClass(/dark/);
      await expect(rows(page)).toHaveCount(5);
      expect((await axe(page)).violations).toEqual([]);
    } finally {
      await setStatus(seed.slugs[1]!, "published");
    }
  });
});
