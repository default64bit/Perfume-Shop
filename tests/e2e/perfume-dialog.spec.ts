import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { gotoHydrated, waitForHydration } from "./support/page";
import { SHOP_MEDIA_ORIGIN, seedShopData, type ShopSeed } from "./support/shop-seed";

// The product dialog over the shop (shop-page slice 12). Needs the same server and database as
// shop.spec.ts; the spec seeds 60 perfumes (three batches) and a historical slug, and removes them.
// Tests tagged `@cross-browser` also run in Firefox and WebKit (`CROSS_BROWSER=1`, see playwright.config.ts).
dotenv.config({ quiet: true });
const DATABASE_URL = process.env.LANDING_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#d8c9b8"/></svg>';
const COUNT = 60;
const RENAMED_INDEX = 24;
const GONE_INDEX = 25;
const OLD_SLUG = "e2e-shop-old-name-24";
const GONE_SLUG = "e2e-shop-gone-25";

test.skip(!DATABASE_URL, "LANDING_E2E_DATABASE_URL or DATABASE_URL is required to seed the shop data");
test.describe.configure({ mode: "default" });

let seed: ShopSeed;
let pool: pg.Pool;
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];

test.beforeAll(async () => {
  seed = await seedShopData(DATABASE_URL!, COUNT);
  pool = new pg.Pool({ connectionString: DATABASE_URL });
  const id = (await q("SELECT id FROM perfumes WHERE slug = $1", [seed.slugs[RENAMED_INDEX]]))[0]!.id as string;
  await q("INSERT INTO perfume_slugs (perfume_id, slug, is_current) VALUES ($1,$2,false)", [id, OLD_SLUG]);
});
test.afterAll(async () => {
  await q("DELETE FROM perfume_slugs WHERE slug = $1", [OLD_SLUG]);
  await pool?.end();
  await seed?.cleanup();
});
test.beforeEach(async ({ context }) => {
  await context.route(`${SHOP_MEDIA_ORIGIN}/**`, (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
  await context.route("**/_media/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
});

/** The shop in a state of its own (shared pages are cached per canonical state): see shop-filters.spec.ts. */
async function visit(page: Page, path: string) {
  const [pathname, query = ""] = path.split("?");
  await gotoHydrated(page, `${pathname}?${query ? `${query}&` : ""}occasion=${randomUUID()}`);
  await expect(page).not.toHaveURL(/occasion=/);
}
const cards = (page: Page) => page.locator("[data-slot='shop-product']");
const dialog = (page: Page) => page.getByRole("dialog");
const cardLink = (page: Page, index: number) => cards(page).nth(index).locator("h2 a");
const scrollY = (page: Page) => page.evaluate(() => Math.round(window.scrollY));
const nameOf = (index: number, locale: "fa" | "en") => seed.names[index]![locale];
async function loadAllBatches(page: Page) {
  for (const count of [48, 60]) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(cards(page)).toHaveCount(count);
  }
}

test.describe("the product dialog", () => {
  test("opens from a card, keeps the shop behind it, and closing returns to the same batches, offset and card @cross-browser", async ({ page }) => {
    await visit(page, "/en/shop");
    await loadAllBatches(page);
    const link = cardLink(page, 30);
    await link.scrollIntoViewIfNeeded();
    const offset = await scrollY(page);
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/en/perfume/${seed.slugs[30]}$`));
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toHaveAccessibleName(nameOf(30, "en"));
    await expect(dialog(page).getByRole("heading", { level: 2, name: nameOf(30, "en") })).toBeVisible();
    // The shop stays mounted behind the scrim: nothing it loaded is gone and the window did not move.
    await expect(cards(page)).toHaveCount(COUNT);
    expect(await scrollY(page)).toBe(offset);

    await dialog(page).getByRole("button", { name: "Close" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/en\/shop$/);
    await expect(cards(page)).toHaveCount(COUNT);
    expect(await scrollY(page)).toBe(offset);
    await expect(link).toBeFocused();
  });

  test("closes with Escape and with a click outside, going back one history step each time", async ({ page }) => {
    await visit(page, "/en/shop");
    const before = await page.evaluate(() => history.length);
    await cardLink(page, 2).click();
    await expect(dialog(page)).toBeVisible();
    expect(await page.evaluate(() => history.length)).toBe(before + 1);
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/en\/shop$/);
    await expect(cardLink(page, 2)).toBeFocused();

    await cardLink(page, 3).click();
    await expect(dialog(page)).toBeVisible();
    await page.mouse.click(4, 4);
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/en\/shop$/);
    await expect(cardLink(page, 3)).toBeFocused();
    // The dialog entries were removed by going back, not stacked: Forward reopens the last one only.
    await page.goForward();
    await expect(dialog(page)).toBeVisible();
  });

  test("Back closes it and Forward reopens it with the same perfume @cross-browser", async ({ page }) => {
    await visit(page, "/en/shop");
    await cardLink(page, 4).click();
    await expect(dialog(page)).toBeVisible();
    await page.goBack();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/en\/shop$/);
    await expect(cards(page)).toHaveCount(24);
    await page.goForward();
    await expect(dialog(page)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/en/perfume/${seed.slugs[4]}$`));
    await expect(dialog(page).getByRole("heading", { level: 2, name: nameOf(4, "en") })).toBeVisible();
  });

  test("keeps the filters of the shop behind it", async ({ page }) => {
    await visit(page, "/en/shop?gender=unisex&sort=oldest");
    await cardLink(page, 0).click();
    await expect(dialog(page)).toBeVisible();
    await dialog(page).getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL(/\/en\/shop\?gender=unisex&sort=oldest$/);
    await expect(page.locator("aside[data-slot='shop-filters']").getByRole("button", { name: "Unisex", exact: true })).toHaveAttribute("aria-pressed", "true");
  });

  test("uses the Persian address and returns to the Persian shop", async ({ page }) => {
    await visit(page, "/shop");
    await cardLink(page, 1).click();
    await expect(page).toHaveURL(new RegExp(`/perfume/${seed.slugs[1]}$`));
    await expect(dialog(page).getByRole("heading", { level: 2, name: nameOf(1, "fa") })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/shop$/);
  });

  test("shows the perfume's name as the tab title while open and the shop's title again after closing", async ({ page }) => {
    await visit(page, "/en/shop");
    const shopTitle = await page.title();
    await cardLink(page, 5).click();
    await expect(dialog(page)).toBeVisible();
    await expect(page).toHaveTitle(new RegExp(nameOf(5, "en")));
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveTitle(shopTitle);
  });

  test("emits no canonical, hreflang, structured data or meta of its own", async ({ page }) => {
    await visit(page, "/en/shop");
    const head = () => page.evaluate(() => ({ canonical: document.querySelector("link[rel=canonical]")?.getAttribute("href") ?? null, ld: document.querySelectorAll("script[type='application/ld+json']").length, alternates: document.querySelectorAll("link[rel=alternate][hreflang]").length }));
    const before = await head();
    await cardLink(page, 6).click();
    await expect(dialog(page)).toBeVisible();
    const open = await head();
    expect(open.ld).toBe(before.ld);
    expect(await page.locator("script[type='application/ld+json']").evaluateAll((els) => els.map((el) => el.textContent ?? "").join(" "))).not.toContain('"Product"');
    expect(open.canonical).not.toContain("/perfume/");
    expect(open.alternates).toBe(before.alternates);
  });
});

test.describe("opening it any other way shows the dedicated page", () => {
  test("a refresh while the dialog is open renders the page, and Back leads to the shop's fresh first batch @cross-browser", async ({ page }) => {
    await visit(page, "/en/shop");
    await loadAllBatches(page);
    await cardLink(page, 40).click();
    await expect(dialog(page)).toBeVisible();
    await page.reload();
    await waitForHydration(page);
    await expect(page.locator("[data-page='perfume']")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: nameOf(40, "en") })).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(/\/en\/shop$/);
    await expect(page.locator("[data-page='shop']")).toBeVisible();
    await expect(cards(page)).toHaveCount(24);
    await expect(dialog(page)).toHaveCount(0);
    // Forward leads to the page again, never to a dialog: this document did not mint that entry's token.
    await page.goForward();
    await expect(page.locator("[data-page='perfume']")).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
  });

  test("a pasted link renders the page with no history to go back to", async ({ page }) => {
    await gotoHydrated(page, `/en/perfume/${seed.slugs[7]}`, { fresh: true });
    await expect(page.locator("[data-page='perfume']")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: nameOf(7, "en") })).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    expect(await page.evaluate(() => (history.state as { back?: string | null } | null)?.back ?? null)).toBeNull();
  });

  test("a Ctrl or Cmd click follows the link into a new tab instead of opening the dialog", async ({ page, context }) => {
    await visit(page, "/en/shop");
    const opened = context.waitForEvent("page");
    await cardLink(page, 8).click({ modifiers: ["ControlOrMeta"] });
    const tab = await opened;
    await tab.waitForLoadState();
    await expect(tab).toHaveURL(new RegExp(`/en/perfume/${seed.slugs[8]}$`));
    await expect(tab.getByRole("heading", { level: 1, name: nameOf(8, "en") })).toBeVisible();
    await expect(dialog(tab)).toHaveCount(0);
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/en\/shop$/);
  });

  test("a middle click follows the link too", async ({ page, context }) => {
    await visit(page, "/en/shop");
    const opened = context.waitForEvent("page");
    await cardLink(page, 9).click({ button: "middle" });
    const tab = await opened;
    await tab.waitForLoadState();
    await expect(tab).toHaveURL(new RegExp(`/en/perfume/${seed.slugs[9]}$`));
    await expect(dialog(page)).toHaveCount(0);
  });

  test("the dedicated page's '< Shop' link goes Back when it was reached from the shop", async ({ page }) => {
    await visit(page, "/en/shop");
    await loadAllBatches(page);
    await cardLink(page, 40).click();
    await expect(dialog(page)).toBeVisible();
    await page.reload();
    await waitForHydration(page);
    await expect(page.locator("[data-page='perfume']")).toBeVisible();
    await page.locator("[data-slot='perfume-back']").click();
    await expect(page).toHaveURL(/\/en\/shop$/);
  });
});

test.describe("phone width", () => {
  test("a tap navigates to the dedicated page without a dialog, and Back restores the shop at its batches and offset", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await visit(page, "/en/shop");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => cards(page).count()).toBeGreaterThanOrEqual(48);
    const loaded = await cards(page).count();
    const link = cardLink(page, 30);
    await link.scrollIntoViewIfNeeded();
    const offset = await scrollY(page);
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/en/perfume/${seed.slugs[30]}$`));
    await expect(page.getByRole("heading", { level: 1, name: nameOf(30, "en") })).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(/\/en\/shop$/);
    await expect(cards(page)).toHaveCount(loaded);
    await expect.poll(() => scrollY(page)).toBeGreaterThan(offset - 80);
    expect(Math.abs((await scrollY(page)) - offset)).toBeLessThan(80);
  });
});

test.describe("a stale card", () => {
  /** Rewrites the second batch of the shop as an older list would have shown it. */
  async function staleSecondBatch(page: Page) {
    await page.route(/\/api\/v1\/catalog\/perfumes\?.*cursor=/, async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { items: { slug: string }[] };
      body.items[0]!.slug = OLD_SLUG;
      body.items[1]!.slug = GONE_SLUG;
      await route.fulfill({ response, json: body });
    });
  }

  test("a renamed perfume opens in the dialog and the address is corrected in place", async ({ page }) => {
    await staleSecondBatch(page);
    await visit(page, "/en/shop");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(cards(page)).toHaveCount(48);
    const before = await page.evaluate(() => history.length);
    await cards(page).nth(RENAMED_INDEX).locator("h2 a").click();
    await expect(page).toHaveURL(new RegExp(`/en/perfume/${seed.slugs[RENAMED_INDEX]}$`));
    await expect(dialog(page).getByRole("heading", { level: 2, name: nameOf(RENAMED_INDEX, "en") })).toBeVisible();
    expect(await page.evaluate(() => history.length)).toBe(before + 1);
    await page.goBack();
    await expect(page).toHaveURL(/\/en\/shop$/);
  });

  test("a removed perfume becomes a full page load that answers the server's 404", async ({ page }) => {
    await staleSecondBatch(page);
    await visit(page, "/en/shop");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(cards(page)).toHaveCount(48);
    const answered = page.waitForResponse((response) => response.url().endsWith(`/en/perfume/${GONE_SLUG}`) && response.request().resourceType() === "document");
    await cards(page).nth(GONE_INDEX).locator("h2 a").click();
    expect((await answered).status()).toBe(404);
    await expect(dialog(page)).toHaveCount(0);
  });
});

test.describe("layers", () => {
  test("Escape closes only the sign-in dialog opened above the product dialog", async ({ page }) => {
    await visit(page, "/en/shop");
    await cardLink(page, 0).click();
    await expect(dialog(page)).toBeVisible();
    await page.locator("[data-slot='perfume-dialog'] [data-slot='favorite']").click();
    await expect(page.getByRole("dialog", { name: "Sign in" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Sign in" })).toHaveCount(0);
    await expect(dialog(page)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/en/perfume/${seed.slugs[0]}$`));
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/en\/shop$/);
  });
});

test.describe("accessibility of the dialog", () => {
  for (const [locale, path] of [["fa", "/shop"], ["en", "/en/shop"]] as const) {
    for (const scheme of ["light", "dark"] as const) {
      test(`has no automated accessibility violations while open (${locale}, ${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await visit(page, path);
        await cardLink(page, 0).click();
        await expect(dialog(page)).toBeVisible();
        await expect(dialog(page).locator("[data-slot='perfume-detail']")).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
        // The dialog fades in: measure contrast once it has finished, not mid-animation.
        await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
      });
    }
  }
});
