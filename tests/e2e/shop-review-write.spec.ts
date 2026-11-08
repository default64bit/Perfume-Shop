import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { gotoHydrated } from "./support/page";
import { SHOP_MEDIA_ORIGIN, seedShopData, type ShopSeed } from "./support/shop-seed";

// Shop-page slice 14: writing a review. Same setup as shop.spec.ts (a server started with
// NUXT_SMS_PROVIDER=mock on a throwaway database; the spec seeds and removes its own rows).
dotenv.config({ quiet: true });
const DATABASE_URL = process.env.LANDING_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#d8c9b8"/></svg>';
const PHONE = "+989125550141";
const PHONE_INPUT = "۰۹۱۲۵۵۵۰۱۴۱";

test.skip(!DATABASE_URL, "LANDING_E2E_DATABASE_URL or DATABASE_URL is required to seed the shop data");
test.describe.configure({ mode: "default" });

let seed: ShopSeed;
let pool: pg.Pool;
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];
async function removeUser() {
  const who = "(SELECT id FROM users WHERE phone_e164 = $1)";
  await q(`DELETE FROM reviews WHERE user_id IN ${who}`, [PHONE]);
  await q(`DELETE FROM auth_sessions WHERE user_id IN ${who}`, [PHONE]);
  for (const table of ["otp_send_events", "otp_challenges"]) await q(`DELETE FROM ${table} WHERE phone_e164 = $1`, [PHONE]);
  await q("DELETE FROM users WHERE phone_e164 = $1", [PHONE]);
}
test.beforeAll(async () => {
  seed = await seedShopData(DATABASE_URL!, 4);
  pool = new pg.Pool({ connectionString: DATABASE_URL });
});
test.afterAll(async () => {
  await removeUser();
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
const perfumePath = (prefix: string, index = 0) => `${prefix}/perfume/${seed.slugs[index]}`;
const reviewCount = async () => (await q("SELECT count(*)::int AS n FROM reviews WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [PHONE]))[0]!.n as number;

async function signInThroughDialog(page: Page) {
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.locator("input[type=tel]").fill(PHONE_INPUT);
  await dialog.locator("input[type=tel]").press("Enter");
  await expect(dialog.locator('[data-slot="otp-box"]')).toHaveCount(5);
  await dialog.getByRole("button", { name: /Continue|ادامه/ }).click();
}
const composer = (page: Page) => page.locator("[data-slot='review-composer']");
const stars = (page: Page) => page.locator("[data-slot='review-star']");

test.describe("writing a review", () => {
  test("a guest sees the sign-in bar, signs in, lands in an empty focused composer, and nothing is stored until submit", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const calls: string[] = [];
    page.on("request", (request) => request.url().includes("/api/v1/me/reviews") && calls.push(request.method()));
    await gotoHydrated(page, perfumePath("/en"), { fresh: true });
    await expect(page.locator("[data-slot='review-sign-in']")).toHaveText("Sign in to write a review");
    expect(calls).toEqual([]);
    await page.locator("[data-slot='review-sign-in']").click();
    await signInThroughDialog(page);
    await expect(composer(page)).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Write a review" })).toBeVisible();
    await expect(page.locator("[data-slot='review-text']")).toHaveValue("");
    await expect(stars(page).first()).toBeFocused();
    expect(await reviewCount()).toBe(0);
    expect(calls).not.toContain("POST");
  });

  test("submits with validation, shows the Waiting line, stores one pending review, and offers no second", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await gotoHydrated(page, perfumePath("/en", 1), { fresh: true });
    await page.locator("[data-slot='review-sign-in']").click();
    await signInThroughDialog(page);
    await expect(composer(page)).toBeVisible();

    await page.locator("[data-slot='review-text']").fill("Lovely and warm");
    await page.locator("[data-slot='review-submit']").click();
    await expect(page.locator("[data-slot='review-ranking-error']")).toHaveText("Choose a ranking");
    await expect(stars(page).first()).toBeFocused();
    expect(await reviewCount()).toBe(0);

    await stars(page).nth(3).click();
    await expect(stars(page).nth(3)).toHaveAttribute("aria-checked", "true");
    await page.locator("[data-slot='review-text']").fill("   ");
    await page.locator("[data-slot='review-submit']").click();
    await expect(page.locator("[data-slot='review-text-error']")).toHaveText("Write a few words");
    await expect(page.locator("[data-slot='review-text']")).toBeFocused();

    await page.locator("[data-slot='review-text']").fill("Lovely and warm");
    await expect(page.locator("[data-slot='review-count']")).toHaveText("15 / 1000");
    await page.locator("[data-slot='review-submit']").click();
    await expect(composer(page)).toBeHidden();
    await expect(page.getByText("Review sent")).toBeVisible();
    await expect(page.locator("[data-slot='review-waiting']")).toBeVisible();
    await expect(page.locator("[data-slot='review-write']")).toHaveCount(0);
    expect(await q("SELECT status, ranking, body FROM reviews WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [PHONE])).toEqual([{ status: "pending", ranking: 4, body: "Lovely and warm" }]);
    // It is not shown to anyone, and the perfume's rating is unchanged.
    await expect(page.locator("[data-slot='review']")).toHaveCount(0);
    await page.reload();
    await expect(page.locator("[data-slot='review-waiting']")).toBeVisible();
  });

  test("an account with a pending review gets no composer from the sign-in intent", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await gotoHydrated(page, perfumePath("/en", 2), { fresh: true });
    await page.locator("[data-slot='review-sign-in']").click();
    await page.getByRole("dialog").locator("input[type=tel]").fill(PHONE_INPUT);
    // The account exists with a pending review by the time sign-in completes.
    await q("INSERT INTO users (phone_e164, phone_verified_at) VALUES ($1, now()) ON CONFLICT DO NOTHING", [PHONE]);
    const perfumeId = (await q("SELECT id FROM perfumes WHERE slug = $1", [seed.slugs[2]]))[0]!.id;
    await q("INSERT INTO reviews (user_id, perfume_id, ranking, body, status) SELECT id, $2, 5, 'x', 'pending' FROM users WHERE phone_e164 = $1", [PHONE, perfumeId]);
    await page.getByRole("dialog").locator("input[type=tel]").press("Enter");
    await expect(page.getByRole("dialog").locator('[data-slot="otp-box"]')).toHaveCount(5);
    await page.getByRole("dialog").getByRole("button", { name: /Continue|ادامه/ }).click();
    await expect(page.locator("[data-slot='review-waiting']")).toBeVisible();
    await expect(composer(page)).toHaveCount(0);
  });

  test("Esc closes only the composer and focus returns to the Write a review pill", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await gotoHydrated(page, perfumePath("/en", 3), { fresh: true });
    await page.locator("[data-slot='review-sign-in']").click();
    await signInThroughDialog(page);
    await expect(composer(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(composer(page)).toBeHidden();
    await expect(page.locator("[data-slot='review-write']")).toBeFocused();
    await page.locator("[data-slot='review-write']").click();
    await expect(composer(page)).toBeVisible();
    await page.locator("[data-slot='review-close']").click();
    await expect(page.locator("[data-slot='review-write']")).toBeFocused();
  });

  test("the arrow keys move and choose the ranking", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await gotoHydrated(page, perfumePath("/en", 3), { fresh: true });
    await page.locator("[data-slot='review-sign-in']").click();
    await signInThroughDialog(page);
    await stars(page).first().focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(stars(page).nth(2)).toBeFocused();
    await expect(stars(page).nth(2)).toHaveAttribute("aria-label", "3 of 5 stars");
    await page.keyboard.press("Space");
    await expect(stars(page).nth(2)).toHaveAttribute("aria-checked", "true");
  });
});

for (const [locale, prefix] of [["fa", ""], ["en", "/en"]] as const) {
  for (const [device, viewport] of [["desktop", DESKTOP], ["phone", PHONE_VIEW]] as const) {
    for (const scheme of ["light", "dark"] as const) {
      test(`axe: ${locale}, ${device}, ${scheme}: the card for a guest and the open composer have no violations`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await gotoHydrated(page, perfumePath(prefix), { fresh: true });
        await expect(page.locator("[data-slot='review-sign-in']")).toBeVisible();
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        await page.locator("[data-slot='review-sign-in']").click();
        await signInThroughDialog(page);
        await expect(composer(page)).toBeVisible();
        await page.waitForFunction(() => document.getAnimations().length === 0);
        // Phones get a bottom drawer, desktops a centered 480 px dialog.
        const box = (await composer(page).boundingBox())!;
        if (device === "phone") expect(Math.round(box.y + box.height)).toBe(viewport.height);
        else expect(Math.round(box.width)).toBeLessThanOrEqual(480);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      });
    }
  }
}
