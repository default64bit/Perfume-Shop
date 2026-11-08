import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import dotenv from "dotenv";
import pg from "pg";
import { expect, test } from "./support/test";
import { gotoHydrated } from "./support/page";
import { SHOP_MEDIA_ORIGIN, seedShopData, type ShopSeed } from "./support/shop-seed";

// The dedicated perfume page (shop-page slice 11). Needs the same server and database as shop.spec.ts.
// The spec seeds its own rows through the shop seed, adds a second and third photo and a historical
// slug to the first perfume, and removes all of it afterwards.
dotenv.config({ quiet: true });
const DATABASE_URL = process.env.LANDING_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#d8c9b8"/></svg>';

test.skip(!DATABASE_URL, "LANDING_E2E_DATABASE_URL or DATABASE_URL is required to seed the shop data");
test.describe.configure({ mode: "default" });

let seed: ShopSeed;
let pool: pg.Pool;
const extraMedia: string[] = [];
const OLD_SLUG = "e2e-shop-old-name";
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];

test.beforeAll(async () => {
  seed = await seedShopData(DATABASE_URL!, 6);
  pool = new pg.Pool({ connectionString: DATABASE_URL });
  const id = (await q("SELECT id FROM perfumes WHERE slug = $1", [seed.slugs[0]]))[0]!.id as string;
  for (const n of [2, 3]) {
    const media = (await q("INSERT INTO media_objects (bucket, object_key, mime_type, byte_size, width, height) VALUES ('public',$1,'image/webp',500,600,800) RETURNING id", [`e2e-shop/extra${n}.webp`]))[0]!.id as string;
    extraMedia.push(media);
    await q("INSERT INTO perfume_images (perfume_id, media_object_id, alt_fa, alt_en, position, is_primary) VALUES ($1,$2,$3,$4,$5,false)", [id, media, `عکس ${n}`, `Photo ${n}`, n]);
  }
  await q("INSERT INTO perfume_slugs (perfume_id, slug, is_current) VALUES ($1,$2,false)", [id, OLD_SLUG]);
});
test.afterAll(async () => {
  const id = (await q("SELECT id FROM perfumes WHERE slug = $1", [seed.slugs[0]]))[0]?.id;
  if (id) {
    await q("DELETE FROM perfume_slugs WHERE slug = $1", [OLD_SLUG]);
    await q("DELETE FROM perfume_images WHERE perfume_id = $1 AND media_object_id = ANY($2)", [id, extraMedia]);
    await q("DELETE FROM media_objects WHERE id = ANY($1)", [extraMedia]);
  }
  await pool?.end();
  await seed?.cleanup();
});
test.beforeEach(async ({ context }) => {
  await context.route(`${SHOP_MEDIA_ORIGIN}/**`, (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
  await context.route("**/_media/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
});

/** The page's `Product` structured data (the SEO module adds its own graph script beside it). */
const productLd = async (page: import("@playwright/test").Page) => {
  const texts = await page.evaluate(() => [...document.querySelectorAll("script[type='application/ld+json']")].map((script) => script.textContent ?? ""));
  return JSON.parse(texts.find((text) => text.includes("AggregateOffer")) ?? "null");
};

test.describe("the dedicated perfume page", () => {
  test("renders content, the only h1 and the structured data on the server, before any JavaScript runs", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    await context.route(`${SHOP_MEDIA_ORIGIN}/**`, (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
    await context.route("**/_media/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
    const page = await context.newPage();
    await page.goto(`/en/perfume/${seed.slugs[0]}`);
    await expect(page.getByRole("heading", { level: 1, name: seed.names[0]!.en })).toBeVisible();
    await expect(page.locator("h1")).toHaveCount(1);
    const ld = await productLd(page);
    expect(ld).toMatchObject({ "@type": "Product", offers: { priceCurrency: "IRR", lowPrice: 1_500_000, highPrice: 1_500_000, availability: "https://schema.org/InStock" } });
    expect(ld).not.toHaveProperty("aggregateRating");
    const alternates = await page.locator("link[rel='alternate'][hreflang]").evaluateAll((links) => links.map((l) => `${l.getAttribute("hreflang")} ${l.getAttribute("href")}`));
    expect(alternates).toEqual(expect.arrayContaining([expect.stringMatching(new RegExp(`^fa-IR .*/perfume/${seed.slugs[0]}$`)), expect.stringMatching(new RegExp(`^en .*/en/perfume/${seed.slugs[0]}$`))]));
    await context.close();
  });

  test("marks an unavailable perfume OutOfStock and shows the disabled Unavailable button", async ({ page }) => {
    await gotoHydrated(page, `/en/perfume/${seed.slugs[4]}`, { fresh: true });
    await expect(page.locator("[data-slot='perfume-unavailable-button']")).toBeDisabled();
    await expect(page.locator("[data-slot='perfume-size'] input").first()).toBeDisabled();
    const ld = await productLd(page);
    expect(ld.offers.availability).toBe("https://schema.org/OutOfStock");
  });

  test("a historical slug answers a 301 to the current slug, keeping locale and query", async ({ request }) => {
    const res = await request.get(`/en/perfume/${OLD_SLUG}?ref=menu`, { maxRedirects: 0 });
    expect(res.status()).toBe(301);
    expect(res.headers().location).toBe(`/en/perfume/${seed.slugs[0]}?ref=menu`);
    const fa = await request.get(`/perfume/${OLD_SLUG}`, { maxRedirects: 0 });
    expect(fa.status()).toBe(301);
    expect(fa.headers().location).toBe(`/perfume/${seed.slugs[0]}`);
  });

  test("an unknown or draft slug renders the storefront 404", async ({ request }) => {
    await q("UPDATE perfumes SET status = 'draft' WHERE slug = $1", [seed.slugs[5]]);
    try {
      for (const slug of ["e2e-shop-does-not-exist", seed.slugs[5]!]) {
        const res = await request.get(`/en/perfume/${slug}`, { maxRedirects: 0 });
        expect(res.status(), slug).toBe(404);
        expect(await res.text()).toContain("404");
      }
    } finally {
      await q("UPDATE perfumes SET status = 'published' WHERE slug = $1", [seed.slugs[5]]);
    }
  });

  test("lists current-slug perfume URLs in both locales in the sitemap, never the historical slug", async ({ request }) => {
    const body = (await (await request.get("/__sitemap__/fa-IR.xml")).text()) + (await (await request.get("/__sitemap__/en.xml")).text());
    expect(body).toContain(`/perfume/${seed.slugs[0]}`);
    expect(body).toContain(`/en/perfume/${seed.slugs[0]}`);
    expect(body).not.toContain(OLD_SLUG);
  });

  test("the photos are a carousel with a thumbnail carousel, mirror arrow keys in RTL and have no autoplay", async ({ page }) => {
    await gotoHydrated(page, `/perfume/${seed.slugs[0]}`, { fresh: true });
    const thumbs = page.locator("[data-slot='gallery-thumb']");
    await expect(thumbs).toHaveCount(3);
    await expect(thumbs.nth(0)).toHaveAttribute("aria-current", "true");
    await page.locator("[data-slot='perfume-gallery'] [data-slot='carousel']").first().focus();
    await page.keyboard.press("ArrowLeft");
    await expect(thumbs.nth(1)).toHaveAttribute("aria-current", "true");
    await thumbs.nth(2).click();
    await expect(thumbs.nth(2)).toHaveAttribute("aria-current", "true");
    await page.waitForTimeout(1500);
    await expect(thumbs.nth(2)).toHaveAttribute("aria-current", "true");
  });

  test("'< Shop' goes back to the shop it came from, else opens a fresh /shop", async ({ page }) => {
    // On a phone a card tap navigates to this page (from lg it opens the product dialog instead).
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoHydrated(page, `/en/shop?available=1&occasion=${randomUUID()}`);
    await page.locator("[data-slot='shop-product'] h2 a").first().click();
    await expect(page).toHaveURL(/\/en\/perfume\//);
    await page.locator("[data-slot='perfume-back']").click();
    await expect(page).toHaveURL(/\/en\/shop\?available=1/);
    await gotoHydrated(page, `/en/perfume/${seed.slugs[0]}`, { fresh: true });
    await page.locator("[data-slot='perfume-back']").click();
    await expect(page).toHaveURL(/\/en\/shop$/);
  });

  for (const [locale, prefix] of [["fa", ""], ["en", "/en"]] as const) {
    for (const scheme of ["light", "dark"] as const) {
      for (const [device, size] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
        test(`has no axe violations: ${locale}, ${scheme}, ${device}`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: scheme });
          await page.setViewportSize(size);
          await gotoHydrated(page, `${prefix}/perfume/${seed.slugs[0]}`, { fresh: true });
          await expect(page.locator("h1")).toBeVisible();
          const results = await new AxeBuilder({ page }).analyze();
          expect(results.violations).toEqual([]);
        });
      }
    }
  }
});
