import dotenv from "dotenv";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { gotoHydrated } from "./support/page";
import { SHOP_MEDIA_ORIGIN, seedShopData, type ShopSeed } from "./support/shop-seed";

// Shop-page slice 17: Add to cart and its motion. Same setup as shop.spec.ts.
dotenv.config({ quiet: true });
const DATABASE_URL = process.env.LANDING_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#d8c9b8"/></svg>';

test.skip(!DATABASE_URL, "LANDING_E2E_DATABASE_URL or DATABASE_URL is required to seed the shop data");
test.describe.configure({ mode: "default" });

let seed: ShopSeed;
test.beforeAll(async () => {
  seed = await seedShopData(DATABASE_URL!, 5);
});
test.afterAll(async () => {
  await seed?.cleanup();
});
test.beforeEach(async ({ context }) => {
  await context.route(`${SHOP_MEDIA_ORIGIN}/**`, (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
  await context.route("**/_media/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
});

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
/** A dev server can finish compiling lazy chunks just after hydration, so give a click a moment to find its handler. */
const settle = (page: Page) => page.waitForTimeout(1000);
const addButton = (page: Page) => page.locator("[data-slot='perfume-add-to-cart']");
const target = (page: Page) => page.locator("[data-cart-target]:visible").first();
const badge = (page: Page) => page.locator("[data-cart-target]:visible [data-slot='cart-badge']");
const cartCount = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem("perfume-shop:cart:v1") ?? "null")?.lines ?? []).reduce((n: number, l: { quantity: number }) => n + l.quantity, 0));

/** The centre the flight is headed for, read from its last keyframe, and the cart control's centre. */
async function flightEnd(page: Page) {
  return page.evaluate(() => {
    const ghost = document.querySelector("[data-slot='cart-flight']")!;
    const frames = ghost.getAnimations()[0]!.effect!.getKeyframes() as { transform: string }[];
    const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(frames.at(-1)!.transform)!;
    const rect = document.querySelector<HTMLElement>("[data-cart-target]:not([style*='display: none'])")!;
    const visible = [...document.querySelectorAll<HTMLElement>("[data-cart-target]")].find((el) => el.getBoundingClientRect().width > 0)!;
    const r = (visible ?? rect).getBoundingClientRect();
    return { x: Number(m[1]) + 36, y: Number(m[2]) + 36, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
  });
}

for (const [locale, prefix] of [["fa", ""], ["en", "/en"]] as const) {
  for (const [device, viewport] of [["desktop", DESKTOP], ["phone", PHONE]] as const) {
    test.describe(`${locale} ${device}`, () => {
      test.use({ viewport });

      test("adds silently, flies to the cart control, counts on landing and does not open the cart", async ({ page }) => {
        await gotoHydrated(page, `${prefix}/perfume/${seed.slugs[0]}`, { fresh: true });
    await settle(page);
        await expect(badge(page)).toHaveCount(0);
        await addButton(page).click();
        await expect(page.locator("[data-slot='cart-flight']")).toHaveCount(1);
        const end = await flightEnd(page);
        expect(Math.abs(end.x - end.cx)).toBeLessThan(2);
        expect(Math.abs(end.y - end.cy)).toBeLessThan(2);
        // The counter follows the landing, not the click.
        await expect(badge(page)).toHaveText("1".replace("1", locale === "fa" ? "۱" : "1"), { timeout: 3000 });
        await expect(page.locator("[data-slot='cart-flight']")).toHaveCount(0);
        await expect(page.locator("[data-slot='cart-sparkle']")).toHaveCount(0, { timeout: 2000 });
        expect(await cartCount(page)).toBe(1);
        await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
        await expect(page.locator("[data-slot='cart-popover-panel'], [data-slot='cart-drawer']")).toHaveCount(0);
        await expect(target(page)).toBeVisible();
      });
    });
  }
}

test.describe("behaviour", () => {
  test.use({ viewport: DESKTOP });

  test("three rapid clicks fly three bottles and the counter reaches 3", async ({ page }) => {
    await gotoHydrated(page, `/en/perfume/${seed.slugs[1]}`, { fresh: true });
    await settle(page);
    await addButton(page).click();
    await addButton(page).click();
    await addButton(page).click();
    await expect(badge(page)).toHaveText("3", { timeout: 4000 });
    expect(await cartCount(page)).toBe(3);
    await expect(page.locator("[data-slot='cart-flight']")).toHaveCount(0);
  });

  test("the maximum plays no flight and shows the toast", async ({ page }) => {
    await gotoHydrated(page, `/en/perfume/${seed.slugs[2]}`, { fresh: true });
    await settle(page);
    for (let i = 0; i < 5; i += 1) await addButton(page).click();
    await expect(badge(page)).toHaveText("5", { timeout: 6000 });
    await expect(page.locator("[data-slot='cart-flight']")).toHaveCount(0);
    await addButton(page).click();
    await expect(page.getByText("Maximum 5 per bottle size")).toBeVisible();
    await expect(page.locator("[data-slot='cart-flight']")).toHaveCount(0);
    expect(await cartCount(page)).toBe(5);
  });

  test("an unavailable perfume offers only a disabled Unavailable button", async ({ page }) => {
    await gotoHydrated(page, `/en/perfume/${seed.slugs[4]}`, { fresh: true });
    await settle(page);
    await expect(addButton(page)).toHaveCount(0);
    await expect(page.locator("[data-slot='perfume-unavailable-button']")).toBeDisabled();
  });

  test("the flight draws above the open product dialog, which stays open", async ({ page }) => {
    await gotoHydrated(page, "/en/shop", { fresh: true });
    await settle(page);
    await page.locator("[data-slot='shop-product'] h2 a").first().click();
    const dialog = page.getByRole("dialog").first();
    await expect(dialog).toBeVisible();
    await addButton(page).click();
    const ghost = page.locator("[data-slot='cart-flight']");
    await expect(ghost).toHaveCount(1);
    const above = await page.evaluate(() => {
      const flight = getComputedStyle(document.querySelector("[data-slot='cart-flight']")!);
      const dlg = document.querySelector("[role='dialog']")!;
      let el: Element | null = dlg;
      let z = 0;
      while (el) {
        const s = Number(getComputedStyle(el).zIndex);
        if (Number.isFinite(s)) z = Math.max(z, s);
        el = el.parentElement;
      }
      return { flight: Number(flight.zIndex), dialog: z, ghostIsOutsideDialog: !dlg.contains(document.querySelector("[data-slot='cart-flight']")) };
    });
    expect(above.flight).toBeGreaterThan(above.dialog);
    expect(above.ghostIsOutsideDialog).toBe(true);
    await expect(badge(page)).toHaveText("1", { timeout: 3000 });
    await expect(dialog).toBeVisible();
  });
});

test.describe("reduced motion", () => {
  test.use({ viewport: DESKTOP });

  test("nothing flies: the counter changes at once with a brief ring, and the live region announces it", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await gotoHydrated(page, `/en/perfume/${seed.slugs[3]}`, { fresh: true });
    await settle(page);
    await addButton(page).click();
    await expect(page.locator("[data-slot='cart-flight']")).toHaveCount(0);
    await expect(badge(page)).toHaveText("1", { timeout: 1500 });
    await expect(badge(page)).toHaveAttribute("data-ring", "true");
    await expect(page.locator("[data-slot='cart-live']").first()).toHaveText("Cart: 1 bottle");
    await expect(page.locator("[data-slot='cart-sparkle']")).toHaveCount(0);
    await expect(badge(page)).not.toHaveAttribute("data-ring", "true", { timeout: 2000 });
  });
});
