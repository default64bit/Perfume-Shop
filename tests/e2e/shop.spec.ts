import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import dotenv from "dotenv";
import { expect, test } from "./support/test";
import { gotoHydrated } from "./support/page";
import { SHOP_MEDIA_ORIGIN, seedShopData, type ShopSeed } from "./support/shop-seed";

// Needs a server started with NUXT_SMS_PROVIDER=mock, APP_ENV=local and
// NUXT_PUBLIC_MEDIA_BASE_URL=http://media.e2e.test, pointed at the database in
// LANDING_E2E_DATABASE_URL (or DATABASE_URL). The spec seeds and removes only its own rows; run it
// against a throwaway database.
dotenv.config({ quiet: true });
const DATABASE_URL = process.env.LANDING_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#d8c9b8"/></svg>';
const COUNT = 30;
const BATCH = 24;

test.skip(!DATABASE_URL, "LANDING_E2E_DATABASE_URL or DATABASE_URL is required to seed the shop data");
// One shared seed; the tests run in order in one worker.
test.describe.configure({ mode: "default" });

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

/**
 * A state of its own, so a test never reads another test's (or an earlier run's) cached page: the shop
 * pages are cached for 60 s by their canonical state, which ignores a junk `cb` parameter. An occasion id
 * that exists nowhere keys a separate entry; the API ignores it and the page removes it from the URL.
 */
const own = (path: string, extra = "") => `${path}?${extra ? `${extra}&` : ""}occasion=${randomUUID()}`;
const cards = (page: import("@playwright/test").Page) => page.locator("[data-slot='shop-product']");
const apiCalls = (page: import("@playwright/test").Page) => {
  const urls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/catalog/perfumes")) urls.push(request.url());
  });
  return urls;
};
const scrollToEnd = (page: import("@playwright/test").Page) => page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

test.describe("the shop page", () => {
  test("renders the first batch on the server, before any JavaScript runs", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    await context.route(`${SHOP_MEDIA_ORIGIN}/**`, (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
    await context.route("**/_media/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
    const page = await context.newPage();
    await page.goto(own("/shop"));
    await expect(page.getByRole("heading", { level: 1, name: "همه عطرها" })).toBeVisible();
    await expect(cards(page)).toHaveCount(BATCH);
    await expect(page.getByRole("heading", { level: 2, name: seed.names[0]!.fa, exact: true })).toBeVisible();
    await context.close();
  });

  test("loads the next batch as the end of the grid nears, then shows the end row and stops asking", async ({ page }) => {
    const calls = apiCalls(page);
    await gotoHydrated(page, own("/en/shop"));
    await expect(page.getByRole("heading", { level: 1, name: "All perfumes" })).toBeVisible();
    await expect(cards(page)).toHaveCount(BATCH);
    await scrollToEnd(page);
    await expect(cards(page)).toHaveCount(COUNT);
    await expect(page.locator("[data-slot='shop-end']")).toHaveText("You've seen every perfume.");
    await expect(page.locator("[data-slot='shop-live']")).toHaveText(`${COUNT - BATCH} more perfumes loaded`);
    await page.waitForTimeout(500);
    // The first batch was fetched on the server; the client asked for exactly one more.
    expect(calls.filter((url) => url.includes("cursor="))).toHaveLength(1);
    const hrefs = await cards(page).locator("h2 a").evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).getAttribute("href")));
    expect(new Set(hrefs).size).toBe(COUNT);
    expect(hrefs[0]).toBe(`/en/perfume/${seed.slugs[0]}`);
  });

  test("keeps the loaded cards on a failed batch and recovers on Retry without duplicates", async ({ page }) => {
    let failures = 0;
    await page.route(/\/api\/v1\/catalog\/perfumes\?.*cursor=/, (route) => {
      if (failures === 0) {
        failures += 1;
        return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ statusCode: 500, data: { code: "internal-error" } }) });
      }
      return route.continue();
    });
    await gotoHydrated(page, own("/en/shop"));
    await expect(cards(page)).toHaveCount(BATCH);
    await scrollToEnd(page);
    await expect(page.locator("[data-slot='shop-more-error']")).toContainText("We couldn't load more perfumes.");
    await expect(cards(page)).toHaveCount(BATCH);
    await page.locator("[data-slot='shop-more-retry']").click();
    await expect(cards(page)).toHaveCount(COUNT);
    await expect(page.locator("[data-slot='shop-more-error']")).toHaveCount(0);
    const hrefs = await cards(page).locator("h2 a").evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).getAttribute("href")));
    expect(new Set(hrefs).size).toBe(COUNT);
  });

  test("restores a copied URL's filters and shows only what matches", async ({ page }) => {
    await gotoHydrated(page, own("/shop", "gender=unisex&available=1"));
    const expected = Array.from({ length: COUNT }, (_, i) => i).filter((i) => i % 3 === 2 && i % 5 !== 4).length;
    await expect(cards(page)).toHaveCount(expected);
    await expect(page.locator("[data-slot='shop-product'][data-unavailable='true']")).toHaveCount(0);
  });

  test("searches from the box, keeps the URL in sync and clears with the clear button", async ({ page }) => {
    await gotoHydrated(page, own("/en/shop"));
    const box = page.getByRole("searchbox", { name: "Search the shop" });
    await box.fill("Scent 03");
    await box.press("Enter");
    await expect(page).toHaveURL(/\/en\/shop\?q=Scent(%20|\+)03$/);
    await expect(cards(page)).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 2, name: "Shop Scent 03" })).toBeVisible();
    await page.locator("[data-slot='shop-search-clear']").click();
    await expect(page).toHaveURL(/\/en\/shop$/);
    await expect(cards(page)).toHaveCount(BATCH);
  });

  test("shows the empty state and clears the search from it", async ({ page }) => {
    await gotoHydrated(page, "/shop?q=zzzzqqqq");
    await expect(page.locator("[data-slot='empty-state']")).toContainText("عطری پیدا نشد");
    await expect(cards(page)).toHaveCount(0);
    await page.locator("[data-slot='shop-clear-search']").click();
    await expect(page).toHaveURL(/\/shop$/);
    await expect(cards(page)).toHaveCount(BATCH);
  });

  test("silently removes an id that matches no brand from the URL and shows the unfiltered results", async ({ page }) => {
    await gotoHydrated(page, `/shop?brand=${randomUUID()}`);
    await expect(page).toHaveURL((url) => !url.search.includes("brand"));
    await expect(cards(page)).toHaveCount(BATCH);
  });

  test("shows the compact card on a phone and the desktop card with its notes line on a laptop", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await gotoHydrated(page, own("/en/shop"));
    await expect(cards(page).first().locator("[data-slot='shop-product-notes']")).toBeHidden();
    await expect(cards(page).first().locator("[data-slot='shop-product-price']")).toContainText("From");
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(cards(page).first().locator("[data-slot='shop-product-notes']")).toHaveText("Amber, Cedar");
    await expect(page.locator("[data-slot='shop-product'][data-unavailable='true']").first().locator("[data-slot='shop-product-price']")).toHaveText("Unavailable");
  });

  for (const [locale, path] of [["fa", "/shop"], ["en", "/en/shop"]] as const) {
    for (const scheme of ["light", "dark"] as const) {
      test(`has no automated accessibility violations (${locale}, ${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await gotoHydrated(page, own(path));
        await expect(cards(page)).toHaveCount(BATCH);
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
        expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(" | ")}`)).toEqual([]);
      });
    }
  }
});
