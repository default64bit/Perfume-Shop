import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import { expect, test } from "./support/test";
import { gotoHydrated } from "./support/page";
import { SHOP_MEDIA_ORIGIN, seedShopData, type ShopSeed } from "./support/shop-seed";
import { createReviewFactory } from "../fixtures/review-factory";

// Reading reviews on the dedicated perfume page (shop-page slice 13). The spec seeds its own perfumes
// through the shop seed and its own reviews, authors and orders through the review factory, and removes
// all of it afterwards: run it against a throwaway database with the server of shop.spec.ts. No order
// is created here (orders are immutable for the application's database role, so a spec could not remove
// it); the Buyer mark is covered by the integration and component tests.
dotenv.config({ quiet: true });
const DATABASE_URL = process.env.LANDING_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#d8c9b8"/></svg>';

test.skip(!DATABASE_URL, "LANDING_E2E_DATABASE_URL or DATABASE_URL is required to seed the shop data");
test.describe.configure({ mode: "default" });

let seed: ShopSeed;
let pool: pg.Pool;
let reviewed: { id: string; slug: string };
let bare: { id: string; slug: string };
const authors: string[] = [];
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];
const factory = createReviewFactory(q);

test.beforeAll(async () => {
  seed = await seedShopData(DATABASE_URL!, 3);
  pool = new pg.Pool({ connectionString: DATABASE_URL });
  const find = async (slug: string) => ({ id: (await q("SELECT id FROM perfumes WHERE slug = $1", [slug]))[0]!.id as string, slug });
  reviewed = await find(seed.slugs[0]!);
  bare = await find(seed.slugs[1]!);
  // 12 verified reviews, newest verified first is number 12; ranking 5,5,5,5,5,5,4,4,4,4,3,3 -> average 4.33...
  const rankings = [5, 5, 5, 5, 5, 5, 4, 4, 4, 4, 3, 3];
  for (let i = 0; i < 12; i += 1) {
    const at = new Date(Date.UTC(2026, 0, 1, 10, i));
    const made = await factory.review({
      perfumeId: reviewed.id,
      ranking: rankings[i],
      body: i === 11 ? "Line one\nLine two" : `Verified review ${i + 1}`,
      author: i === 10 ? {} : { givenName: i === 11 ? "Sara" : "Mina" },
      verifiedAt: at,
      createdAt: at,
    });
    authors.push(made.userId);
  }
  for (const status of ["pending", "rejected", "hidden"] as const) authors.push((await factory.review({ perfumeId: reviewed.id, status, body: `${status} review` })).userId);
});
test.afterAll(async () => {
  await q("DELETE FROM reviews WHERE user_id = ANY($1)", [authors]);
  await q("DELETE FROM users WHERE id = ANY($1)", [authors]);
  await pool?.end();
  await seed?.cleanup();
});
test.beforeEach(async ({ context }) => {
  await context.route(`${SHOP_MEDIA_ORIGIN}/**`, (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
  await context.route("**/_media/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
});

const rows = (page: import("@playwright/test").Page) => page.locator("[data-slot='review']");
// The perfume pages are shared-cached by full URL for 60 s: a unique query keeps each test's page fresh.
const open = (page: import("@playwright/test").Page, path: string) => gotoHydrated(page, path, { fresh: true });

test.describe("reading reviews on the perfume page", () => {
  test("lists 10 of 12 verified reviews newest-verified first, and 'Show more reviews' adds the last 2", async ({ page }) => {
    await open(page, `/en/perfume/${reviewed.slug}`);
    await expect(rows(page)).toHaveCount(10);
    await expect(rows(page).first().locator("[data-slot='review-body']")).toHaveText("Line one\nLine two");
    await expect(rows(page).nth(1).locator("[data-slot='review-body']")).toHaveText("Verified review 11");
    await expect(page.getByText("pending review")).toHaveCount(0);
    await expect(page.getByText("rejected review")).toHaveCount(0);
    await expect(page.getByText("hidden review")).toHaveCount(0);
    await page.locator("[data-slot='reviews-more']").click();
    await expect(rows(page)).toHaveCount(12);
    await expect(page.locator("[data-slot='reviews-more']")).toHaveCount(0);
    await expect(page.locator("[data-slot='reviews-live']")).toHaveText("2 more reviews loaded");
    const bodies = await rows(page).locator("[data-slot='review-body']").allTextContents();
    expect(new Set(bodies).size).toBe(12);
  });

  test("shows the average and the count of all 12, with proportionally filled stars", async ({ page }) => {
    await open(page, `/en/perfume/${reviewed.slug}`);
    // (6 x 5 + 4 x 4 + 2 x 3) / 12 = 4.333...
    await expect(page.locator("[data-slot='reviews-average']")).toHaveText("4.3");
    await expect(page.locator("[data-slot='reviews-count']")).toHaveText("12 verified");
    const fills = await page.locator("[data-slot='reviews-stars'] [data-slot='star-fill']").evaluateAll((els) => els.map((el) => (el as HTMLElement).style.width));
    expect(fills).toEqual(["100%", "100%", "100%", "100%", "33%"]);
  });

  test("shows initials, a neutral avatar without a name, and never a phone number", async ({ page }) => {
    await open(page, `/en/perfume/${reviewed.slug}`);
    await expect(page.locator("[data-slot='review-buyer']")).toHaveCount(0);
    await expect(rows(page).first().locator("[data-slot='review-avatar']")).toHaveText("S");
    await expect(rows(page).nth(1).locator("[data-slot='review-avatar']")).toHaveText("");
    await expect(rows(page).nth(1).locator("[data-slot='review-avatar'] svg")).toHaveCount(1);
    expect(await page.locator("[data-slot='reviews']").innerText()).not.toMatch(/\+98|0914/);
  });

  test("renders the reviews in the first HTML, before any JavaScript runs", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    await context.route(`${SHOP_MEDIA_ORIGIN}/**`, (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
    await context.route("**/_media/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
    const page = await context.newPage();
    await page.goto(`/en/perfume/${reviewed.slug}?cb=${Date.now()}`);
    await expect(rows(page)).toHaveCount(10);
    await context.close();
  });

  test("shows five empty stars, 'No ratings yet' and the empty state for a perfume without reviews", async ({ page }) => {
    await open(page, `/en/perfume/${bare.slug}`);
    await expect(page.locator("[data-slot='reviews-no-rating']")).toHaveText("No ratings yet");
    await expect(page.locator("[data-slot='reviews-average']")).toHaveCount(0);
    await expect(page.locator("[data-slot='reviews-empty']")).toContainText("No reviews yet");
    await expect(page.locator("[data-slot='reviews-empty']")).toContainText("The stars stay empty until an admin verifies one.");
  });

  test("keeps reviews visible when the perfume is unavailable", async ({ page }) => {
    await q("UPDATE perfumes SET availability = 'unavailable' WHERE id = $1", [reviewed.id]);
    try {
      await open(page, `/en/perfume/${reviewed.slug}`);
      await expect(page.locator("[data-slot='perfume-unavailable']")).toBeVisible();
      await expect(rows(page)).toHaveCount(10);
    } finally {
      await q("UPDATE perfumes SET availability = 'available' WHERE id = $1", [reviewed.id]);
    }
  });

  test("shows the Persian card with Persian digits", async ({ page }) => {
    await open(page, `/perfume/${reviewed.slug}`);
    await expect(page.locator("[data-slot='reviews-title']")).toHaveText("نظرات");
    await expect(page.locator("[data-slot='reviews-average']")).toHaveText("۴٫۳");
    await expect(page.locator("[data-slot='reviews-count']")).toContainText("۱۲");
    await expect(page.locator("[data-slot='reviews-more']")).toHaveText("نمایش نظرات بیشتر");
  });

  test("recovers from a failed 'Show more reviews' with Retry and keeps the 10 loaded", async ({ page }) => {
    let failed = false;
    await page.route(/\/reviews\?cursor=/, (route) => {
      if (!failed) {
        failed = true;
        return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ statusCode: 500 }) });
      }
      return route.continue();
    });
    await open(page, `/en/perfume/${reviewed.slug}`);
    await page.locator("[data-slot='reviews-more']").click();
    await expect(page.locator("[data-slot='reviews-more-error']")).toContainText("We couldn't load more reviews.");
    await expect(rows(page)).toHaveCount(10);
    await page.locator("[data-slot='reviews-more-error'] button").click();
    await expect(rows(page)).toHaveCount(12);
  });

  for (const [locale, prefix] of [["fa", ""], ["en", "/en"]] as const) {
    for (const scheme of ["light", "dark"] as const) {
      test(`has no automated accessibility violations (${locale}, ${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        for (const slug of [reviewed.slug, bare.slug]) {
          await open(page, `${prefix}/perfume/${slug}`);
          await expect(page.locator("[data-slot='reviews']")).toBeVisible();
          if (slug === reviewed.slug) {
            await page.locator("[data-slot='reviews-more']").click();
            await expect(rows(page)).toHaveCount(12);
          }
          const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
          expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
        }
      });
    }
  }
});
