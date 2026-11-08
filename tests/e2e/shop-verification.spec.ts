import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { gotoHydrated } from "./support/page";
import { SHOP_MEDIA_ORIGIN, seedShopData, type ShopSeed } from "./support/shop-seed";

// Shop-page slice 18, the verification pass (shop-page spec "Verification"): the axe matrix at 1440
// and 390 px in fa (RTL) and en (LTR), light and dark, for the shop and the product dialog (the cart
// dropdown and drawer are in shop-cart.spec.ts, the filters and sort sheet in shop-filters.spec.ts and
// shop-mobile.spec.ts); the acceptance walkthrough from a fresh shopper; the guest guard checks on
// the private review endpoints; and a Core Web Vitals probe. Same setup as shop.spec.ts.
dotenv.config({ quiet: true });
const DATABASE_URL = process.env.LANDING_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#d8c9b8"/></svg>';
const PHONE = "+989125550143";
const PHONE_INPUT = "۰۹۱۲۵۵۵۰۱۴۳";
const SECOND_SIZE_ML = 7777;
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

test.skip(!DATABASE_URL, "LANDING_E2E_DATABASE_URL or DATABASE_URL is required to seed the shop data");
test.describe.configure({ mode: "default" });

let seed: ShopSeed;
let pool: pg.Pool;
let secondSizeId: string;
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];
async function removeUser() {
  const who = "(SELECT id FROM users WHERE phone_e164 = $1)";
  await q(`DELETE FROM reviews WHERE user_id IN ${who}`, [PHONE]);
  await q(`DELETE FROM auth_sessions WHERE user_id IN ${who}`, [PHONE]);
  for (const table of ["otp_send_events", "otp_challenges"]) await q(`DELETE FROM ${table} WHERE phone_e164 = $1`, [PHONE]);
  await q("DELETE FROM users WHERE phone_e164 = $1", [PHONE]);
}
test.beforeAll(async () => {
  seed = await seedShopData(DATABASE_URL!, 12);
  pool = new pg.Pool({ connectionString: DATABASE_URL });
  // A second enabled size with prices for every seeded perfume, so a shopper can add two sizes.
  secondSizeId = (await q("INSERT INTO bottle_sizes (size_ml, enabled) VALUES ($1, true) RETURNING id", [SECOND_SIZE_ML]))[0]!.id as string;
  await q("INSERT INTO perfume_size_prices (perfume_id, bottle_size_id, price_toman) SELECT id, $2, 400000 FROM perfumes WHERE slug = ANY($1)", [seed.slugs, secondSizeId]);
});
test.afterAll(async () => {
  await removeUser();
  await q("DELETE FROM perfume_size_prices WHERE bottle_size_id = $1", [secondSizeId]);
  await q("DELETE FROM bottle_sizes WHERE id = $1", [secondSizeId]);
  await pool?.end();
  await seed?.cleanup();
});
test.beforeEach(async ({ context }) => {
  await removeUser();
  await context.route(`${SHOP_MEDIA_ORIGIN}/**`, (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
  await context.route("**/_media/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
});

const DESKTOP = { width: 1440, height: 900 };
const PHONE_VIEW = { width: 390, height: 844 };
/** A state of its own: an unknown occasion id keys a separate shared-cache entry and is dropped from the URL once the page loads. */
const own = (path: string) => `${path}${path.includes("?") ? "&" : "?"}occasion=${randomUUID()}`;
const cards = (page: Page) => page.locator("[data-slot='shop-product']");
const violations = async (page: Page) => (await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
/**
 * Opens the first card's perfume in the dialog, retrying: a dev server can still reload the page once
 * while it optimises dependencies, and a click just before that falls back to the dedicated page.
 */
async function openFirstInDialog(page: Page, shopPath: string) {
  await expect(async () => {
    if (!(await page.getByRole("dialog").first().isVisible())) {
      if (/\/perfume\//.test(page.url())) await gotoHydrated(page, own(shopPath));
      await expect(cards(page).first()).toBeVisible();
      await cards(page).first().locator("h2 a").click();
    }
    await expect(page.getByRole("dialog").first()).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 20_000 });
}
const animationsDone = (page: Page) => page.waitForFunction(() => document.getAnimations().length === 0);

test.describe("axe matrix: the shop and the product dialog", () => {
  for (const [locale, prefix] of [["fa", ""], ["en", "/en"]] as const) {
    for (const [device, viewport] of [["1440", DESKTOP], ["390", PHONE_VIEW]] as const) {
      for (const scheme of ["light", "dark"] as const) {
        test(`the shop has no violations: ${locale}, ${device} px, ${scheme}`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: scheme });
          await page.setViewportSize(viewport);
          await gotoHydrated(page, own(`${prefix}/shop`));
          await expect(cards(page).first()).toBeVisible();
          await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
          expect(await violations(page)).toEqual([]);
        });
      }
    }
    for (const scheme of ["light", "dark"] as const) {
      test(`the open product dialog has no violations: ${locale}, 1440 px, ${scheme}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(DESKTOP);
        await gotoHydrated(page, own(`${prefix}/shop`));
        await openFirstInDialog(page, `${prefix}/shop`);
        await expect(page.locator("[data-slot='perfume-add-to-cart']")).toBeVisible();
        await animationsDone(page);
        expect(await violations(page)).toEqual([]);
      });
    }
  }
});

test.describe("guard checks", () => {
  test("the private review endpoints reject a guest and never cache", async ({ request }) => {
    const id = "0190a000-0000-7000-8000-0000000000a1";
    const get = await request.get(`/api/v1/me/reviews/${id}`);
    expect(get.status()).toBe(401);
    expect(get.headers()["cache-control"]).toContain("no-store");
    // The CSRF guard compares the Origin with the configured site origin, which may differ from the
    // address under test: try both. No origin may get a submission through; the configured one gets 401.
    const siteOrigin = new URL(/<loc>([^<]+)<\/loc>/.exec(await (await request.get("/sitemap_index.xml")).text())![1]!).origin;
    const own = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000";
    const statuses: number[] = [];
    const sameHostLocalhost = `http://localhost:${new URL(own).port}`;
    for (const origin of [siteOrigin, own, sameHostLocalhost, "https://evil.example"]) {
      statuses.push((await request.post(`/api/v1/me/reviews/${id}`, { data: { ranking: 5, body: "x" }, headers: { origin } })).status());
    }
    expect(statuses.every((status) => status === 401 || status === 403)).toBe(true);
    // (The guest answer itself, 401, is asserted on the GET above; with a mismatched site origin the CSRF guard answers first.)
    expect(statuses.at(-1)).toBe(403);
    expect((await q("SELECT count(*)::int AS n FROM reviews WHERE body = 'x'"))[0]!.n).toBe(0);
  });
});

test.describe("acceptance walkthrough", () => {
  test.use({ viewport: DESKTOP });

  test("a shopper filters, opens a perfume in the dialog, adds two sizes, signs in and writes a review; the cart survives a refresh and a sign-out", async ({ page }) => {
    // 1. Filter: the Men filter (men and unisex perfumes) narrows the grid, in the URL.
    await gotoHydrated(page, own("/en/shop"));
    await expect.poll(() => cards(page).count()).toBeGreaterThanOrEqual(12); // the seed, plus any other published perfume
    const all = await cards(page).count();
    await page.locator("aside[data-slot='shop-filters']").getByRole("button", { name: "Men", exact: true }).click();
    await expect(page).toHaveURL(/gender=men/);
    // Men keeps men's and unisex perfumes only, so the women's seeded ones drop out.
    await expect.poll(() => cards(page).count()).toBeLessThan(all);

    // 2. Open a perfume in the dialog over the shop.
    const name = (await cards(page).first().locator("h2").textContent())!.trim();
    await openFirstInDialog(page, "/en/shop?gender=men");
    const dialog = page.getByRole("dialog").first();
    await expect(page).toHaveURL(/\/en\/perfume\//);
    await expect(dialog.getByRole("heading", { name })).toBeVisible();

    // 3. Add two sizes.
    const radios = dialog.locator("input[type='radio']");
    await expect(radios).toHaveCount(2);
    await dialog.locator("[data-slot='perfume-add-to-cart']").click();
    await radios.nth(1).check({ force: true });
    await dialog.locator("[data-slot='perfume-add-to-cart']").click();
    const badge = page.locator("[data-cart-target]:visible [data-slot='cart-badge']");
    await expect(badge).toHaveText("2", { timeout: 4000 });
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("perfume-shop:cart:v1")!).lines.map((l: { sizeMl: number; quantity: number }) => `${l.sizeMl}x${l.quantity}`));
    expect(await stored()).toEqual(["7776x1", "7777x1"]);

    // 4. Sign in from the review bar (a review intent), and write a review: it is stored pending.
    await dialog.locator("[data-slot='review-sign-in']").click();
    const signIn = page.getByRole("dialog").last();
    await signIn.locator("input[type=tel]").fill(PHONE_INPUT);
    await signIn.locator("input[type=tel]").press("Enter");
    await expect(signIn.locator('[data-slot="otp-box"]')).toHaveCount(5);
    await signIn.getByRole("button", { name: /Continue|ادامه/ }).click();
    const composer = page.locator("[data-slot='review-composer']");
    await expect(composer).toBeVisible();
    expect((await q("SELECT count(*)::int AS n FROM reviews WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [PHONE]))[0]!.n).toBe(0);
    await composer.locator("[data-slot='review-star']").nth(3).click();
    await composer.locator("[data-slot='review-text']").fill("Walkthrough review");
    await composer.locator("[data-slot='review-submit']").click();
    await expect(dialog.locator("[data-slot='review-waiting']")).toBeVisible();
    expect(await q("SELECT status, ranking FROM reviews WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [PHONE])).toEqual([{ status: "pending", ranking: 4 }]);

    // 5. The cart survives signing in, a refresh and a sign-out.
    expect(await stored()).toEqual(["7776x1", "7777x1"]);
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.hydrated === "true");
    await expect(badge).toHaveText("2");
    const loggedOut = await page.evaluate(async () => (await fetch("/api/v1/auth/logout", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status);
    expect(loggedOut).toBeLessThan(300);
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.hydrated === "true");
    await expect(badge).toHaveText("2");
    expect(await stored()).toEqual(["7776x1", "7777x1"]);
    // Signed out again: the guest bar is back and the private endpoint answers 401.
    expect((await page.request.get(`/api/v1/me/reviews/${(await q("SELECT id FROM perfumes LIMIT 1"))[0]!.id}`)).status()).toBe(401);
  });
});

test.describe("Core Web Vitals probe", () => {
  // A dev-server probe through the browser's own observers: LCP and CLS for the two pages. INP needs
  // real interactions and is not measured. Numbers from a dev server are indicative only.
  async function probe(page: Page, path: string) {
    await page.addInitScript(() => {
      const w = window as unknown as { __vitals: { lcp: number; cls: number } };
      w.__vitals = { lcp: 0, cls: 0 };
      new PerformanceObserver((list) => {
        const last = list.getEntries().at(-1);
        if (last) w.__vitals.lcp = last.startTime;
      }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!entry.hadRecentInput) w.__vitals.cls += entry.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
    await gotoHydrated(page, path.includes("/shop") ? own(path) : path, { fresh: true });
    await page.waitForTimeout(2500);
    return page.evaluate(() => (window as unknown as { __vitals: { lcp: number; cls: number } }).__vitals);
  }

  for (const [label, device, viewport, path] of [
    ["/shop", "desktop", DESKTOP, "/en/shop"],
    ["/shop", "phone", PHONE_VIEW, "/en/shop"],
    ["the perfume page", "desktop", DESKTOP, "/en/perfume/"],
    ["the perfume page", "phone", PHONE_VIEW, "/en/perfume/"],
  ] as const) {
    test(`${label} on ${device}: layout shift stays under 0.1 (LCP is recorded)`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const vitals = await probe(page, path.endsWith("/") ? `${path}${seed.slugs[0]}` : path);
      test.info().annotations.push({ type: "vitals", description: `LCP ${Math.round(vitals.lcp)} ms, CLS ${vitals.cls.toFixed(4)} (dev server)` });
      console.log(`VITALS ${label} ${device}: LCP ${Math.round(vitals.lcp)} ms, CLS ${vitals.cls.toFixed(4)}`);
      expect(vitals.lcp).toBeGreaterThan(0);
      expect(vitals.cls).toBeLessThan(0.1);
    });
  }
});
