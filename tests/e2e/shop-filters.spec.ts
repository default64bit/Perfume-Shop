import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import dotenv from "dotenv";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { gotoHydrated } from "./support/page";
import { SHOP_MEDIA_ORIGIN, seedShopData, type ShopSeed } from "./support/shop-seed";

// Same setup as shop.spec.ts (a server on a throwaway database; the spec seeds and removes its rows).
dotenv.config({ quiet: true });
const DATABASE_URL = process.env.LANDING_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#d8c9b8"/></svg>';
const COUNT = 30;

test.skip(!DATABASE_URL, "LANDING_E2E_DATABASE_URL or DATABASE_URL is required to seed the shop data");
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

// The seed's facet rules (see ShopSeed): the expected result of a selection is computed from them here,
// not read back from the page. Index 0 is the newest perfume.
const indexes = (keep: (i: number) => boolean) => Array.from({ length: COUNT }, (_, i) => i).filter(keep);
const gender = (i: number) => (["women", "men", "both"] as const)[i % 3]!;
const unavailable = (i: number) => i % 5 === 4;
const cold = (i: number) => i % 2 === 1;
const price = (i: number) => 150_000 + i * 5_000;

/**
 * Opens a shop URL in a state of its own: the server shares one rendered page (with its filter options)
 * per canonical state for 60 s, so a page cached from an earlier seed would offer deleted brands. An
 * occasion id that exists nowhere keys a separate entry; the page removes it from the URL once it loads.
 */
async function visit(page: Page, path: string) {
  const [pathname, query = ""] = path.split("?");
  await gotoHydrated(page, `${pathname}?${query ? `${query}&` : ""}occasion=${randomUUID()}`);
  await expect(page).not.toHaveURL(/occasion=/);
}
const cards = (page: Page) => page.locator("[data-slot='shop-product']");
const rail = (page: Page) => page.locator("aside[data-slot='shop-filters']");
const chip = (page: Page, name: string) => rail(page).getByRole("button", { name, exact: true });
const titles = (page: Page) => cards(page).locator("h2").allTextContents();
const nameOf = (i: number) => seed.names[i]!.en;
const names = (list: number[]) => list.map(nameOf);
const calls = (page: Page) => {
  const urls: string[] = [];
  page.on("request", (request) => {
    if (/\/api\/v1\/catalog\/perfumes\?/.test(request.url())) urls.push(request.url());
  });
  return urls;
};
/** Pages with fewer than 25 results show everything on the first batch. */
async function expectResults(page: Page, list: number[]) {
  expect(list.length).toBeLessThanOrEqual(24);
  await expect(cards(page)).toHaveCount(list.length);
  expect((await titles(page)).sort()).toEqual(names(list).sort());
}

test.describe("the shop filter rail", () => {
  test("is server-rendered with every group, before any JavaScript runs", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    await context.route(`${SHOP_MEDIA_ORIGIN}/**`, (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
    await context.route("**/_media/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
    const page = await context.newPage();
    await page.goto(`/en/shop?occasion=${randomUUID()}`);
    await expect(rail(page)).toBeVisible();
    for (const text of ["Women", "Men", "Unisex", "Cold", "Warm", "Evening", "Amber", "Cedar", "Vanilla", "Shop E2E", "Shop E2E Two"]) {
      await expect(chip(page, text)).toBeVisible();
    }
    await expect(rail(page).getByText("Available only")).toBeVisible();
    // The slider's knobs are drawn once Reka UI has registered them (after hydration); the control is there.
    await expect(rail(page).locator("[data-slot='shop-price']")).toContainText("150,000 Toman");
    await context.close();
  });

  test("is a 300 px panel beside the results on a laptop, and hidden with the sort control on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await visit(page, "/en/shop");
    expect((await rail(page).locator("> div").boundingBox())!.width).toBe(300);
    const railBox = (await rail(page).boundingBox())!;
    const resultsBox = (await page.locator("[data-slot='shop-results']").boundingBox())!;
    expect(railBox.x + railBox.width).toBeLessThanOrEqual(resultsBox.x);
    await page.setViewportSize({ width: 390, height: 900 });
    await expect(rail(page)).toBeHidden();
    await expect(page.locator("[data-slot='shop-sort']")).toBeHidden();
  });

  test("puts the panel at the inline-start: right in Persian, left in English", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await visit(page, "/shop");
    const fa = { rail: (await rail(page).boundingBox())!, results: (await page.locator("[data-slot='shop-results']").boundingBox())! };
    expect(fa.rail.x).toBeGreaterThan(fa.results.x);
    await visit(page, "/en/shop");
    const en = { rail: (await rail(page).boundingBox())!, results: (await page.locator("[data-slot='shop-results']").boundingBox())! };
    expect(en.rail.x).toBeLessThan(en.results.x);
  });

  test("shows Notes and Brands as carousels inside the rail, without a scrollbar or overflow", async ({ page }) => {
    await visit(page, "/en/shop");
    const railBox = (await rail(page).boundingBox())!;
    for (const slot of ["shop-notes-row", "shop-brands-row"]) {
      const row = page.locator(`[data-slot='${slot}']`);
      await expect(row.locator("[data-slot='filter-carousel-prev']")).toBeDisabled();
      await expect(row.locator("[data-slot='filter-carousel-next']")).toBeVisible();
      const box = (await row.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(railBox.x);
      expect(box.x + box.width).toBeLessThanOrEqual(railBox.x + railBox.width);
      // No native scroll container: the carousel moves the track instead.
      expect(await row.evaluate((node) => [...node.querySelectorAll("*")].some((el) => ["auto", "scroll"].includes(getComputedStyle(el).overflowX)))).toBe(false);
    }
  });

  test("OR inside a group and AND across groups reach the URL and the results", async ({ page }) => {
    await visit(page, "/en/shop");
    const before = await page.evaluate(() => history.length);

    await chip(page, "Women").click();
    await expect(page).toHaveURL(/gender=women$/);
    await expectResults(page, indexes((i) => gender(i) !== "men"));

    // OR: Men added, so women, men and unisex perfumes are all listed (30; the first batch holds 24).
    await chip(page, "Men").click();
    await expect(page).toHaveURL(/gender=men&gender=women$/);
    await expect(cards(page)).toHaveCount(24);
    await expect(chip(page, "Men")).toHaveAttribute("aria-pressed", "true");

    // AND: Cold narrows by temperature as well.
    await chip(page, "Cold").click();
    await expect(page).toHaveURL(/gender=men&gender=women&temperature=cold$/);
    await expectResults(page, indexes(cold));
    // Back leaves the shop's filter states behind (replace, not push).
    expect(await page.evaluate(() => history.length)).toBe(before);
  });

  test("filters by brand, note and occasion, with OR inside a group", async ({ page }) => {
    await visit(page, "/en/shop");
    await chip(page, "Shop E2E Two").click();
    await expect(page).toHaveURL(/brand=[0-9a-f-]{36}$/);
    await expectResults(page, indexes(cold));

    // Vanilla is on every fourth perfume, all of them from brand 1: no match with brand 2 alone.
    await chip(page, "Vanilla").click();
    await expect(page.locator("[data-slot='empty-state']")).toBeVisible();
    await expect(page.locator("[data-slot='empty-state']")).toContainText("No perfumes found");

    // Adding brand 1 (OR) lists the Vanilla perfumes of either brand.
    await chip(page, "Shop E2E").click();
    await expect(page).toHaveURL(/brand=[0-9a-f-]{36}&brand=[0-9a-f-]{36}&note=[0-9a-f-]{36}$/);
    await expectResults(page, indexes((i) => i % 4 === 0));

    await chip(page, "Vanilla").click();
    await chip(page, "Shop E2E").click();
    await chip(page, "Shop E2E Two").click();
    await chip(page, "Evening").click();
    await expect(page).toHaveURL(/occasion=[0-9a-f-]{36}$/);
    await expectResults(page, indexes((i) => i % 3 === 0));
  });

  test("starts from a copied URL with its selection shown", async ({ page }) => {
    await visit(page, "/en/shop?gender=unisex&temperature=cold&available=1");
    await expect(chip(page, "Unisex")).toHaveAttribute("aria-pressed", "true");
    await expect(chip(page, "Cold")).toHaveAttribute("aria-pressed", "true");
    await expect(rail(page).getByRole("switch")).toBeChecked();
    await expectResults(page, indexes((i) => gender(i) === "both" && cold(i) && !unavailable(i)));
  });

  test("the switch hides unavailable perfumes and says so", async ({ page }) => {
    await visit(page, "/en/shop");
    await expect(rail(page).getByText("Unavailable perfumes stay listed.")).toBeVisible();
    await rail(page).getByRole("switch").click();
    await expect(page).toHaveURL(/available=1$/);
    await expect(rail(page).getByText("Unavailable perfumes are hidden.")).toBeVisible();
    await expect(page.locator("[data-slot='shop-product'][data-unavailable='true']")).toHaveCount(0);
    await rail(page).getByRole("switch").click();
    await expect(page).toHaveURL(/\/en\/shop$/);
  });

  test("Clear all removes filters, price and availability, keeps the search and sort, and returns focus to the panel", async ({ page }) => {
    await visit(page, "/en/shop?q=Scent&sort=oldest");
    await expect(rail(page).locator("[data-slot='shop-filters-clear']")).toHaveCount(0);
    await chip(page, "Women").click();
    await chip(page, "Cold").click();
    await rail(page).getByRole("switch").click();
    await expect(page).toHaveURL(/gender=women/);
    await expect(rail(page).locator("[data-slot='shop-filters-clear']")).toBeVisible();
    await rail(page).getByRole("button", { name: "Clear all" }).click();
    await expect(page).toHaveURL(/\/en\/shop\?q=Scent&sort=oldest$/);
    await expect(rail(page).locator("[data-slot='shop-filters-clear']")).toHaveCount(0);
    await expect(chip(page, "Women")).toHaveAttribute("aria-pressed", "false");
    await expect(rail(page)).toBeFocused();
  });

  test("announces updated results to assistive technology after a change, not on first load", async ({ page }) => {
    await visit(page, "/en/shop");
    await expect(page.locator("[data-slot='shop-live']")).toHaveText("");
    await chip(page, "Cold").click();
    await expect(page.locator("[data-slot='shop-live']")).toHaveText("Results updated");
  });

  test("returns a scrolled grid to its first card when a filter changes", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await visit(page, "/en/shop");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
    // The rail follows the page, so it can still be used at the bottom.
    await chip(page, "Unisex").click();
    await expect(cards(page)).toHaveCount(10);
    await expect.poll(() => page.locator("[data-slot='shop-results']").evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(0);
  });
});

test.describe("the price slider", () => {
  const slider = (page: Page, which: "low" | "high"): Locator => page.locator(`[data-slot='shop-slider-${which}']`);

  test("spans the published prices rounded to the step, with named knobs and amounts in Toman", async ({ page }) => {
    await visit(page, "/en/shop");
    await expect(slider(page, "low")).toHaveAttribute("aria-label", "Minimum price");
    await expect(slider(page, "low")).toHaveAttribute("aria-valuenow", "150000");
    await expect(slider(page, "low")).toHaveAttribute("aria-valuetext", "150,000 Toman");
    // 295,000 is the highest price; the slider's top is 300,000 so the knob can reach it.
    await expect(slider(page, "high")).toHaveAttribute("aria-valuenow", "300000");
    await expect(page.locator("[data-slot='shop-price-high']")).toHaveText("300,000 Toman");
  });

  test("shows Persian digits and تومان in Persian", async ({ page }) => {
    await visit(page, "/shop");
    await expect(page.locator("[data-slot='shop-price-low']")).toHaveText("۱۵۰٬۰۰۰ تومان");
    await expect(page.locator("[data-slot='shop-price-high']")).toHaveText("۳۰۰٬۰۰۰ تومان");
  });

  test("moves a knob from the keyboard and asks once, 300 ms after the last key", async ({ page }) => {
    const requests = calls(page);
    await visit(page, "/en/shop");
    requests.length = 0;
    await slider(page, "low").focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    // The amount follows the key at once; the URL and the request wait for the pause.
    await expect(page.locator("[data-slot='shop-price-low']")).toHaveText("170,000 Toman");
    await expect(page).toHaveURL(/priceMin=170000$/);
    await expect.poll(() => requests.filter((url) => url.includes("priceMin=170000")).length).toBe(1);
    expect(requests.filter((url) => url.includes("priceMin=")).length).toBe(1);
    const expected = indexes((i) => price(i) >= 170_000);
    await expect(cards(page).first().locator("h2")).toHaveText(nameOf(expected[0]!));
  });

  test("keeps the low and high knobs apart and applies both bounds", async ({ page }) => {
    await visit(page, "/en/shop");
    await slider(page, "high").focus();
    await page.keyboard.press("PageDown");
    await slider(page, "low").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page).toHaveURL(/priceMax=\d+&priceMin=160000$|priceMin=160000&priceMax=\d+$/);
    const max = Number(new URL(page.url()).searchParams.get("priceMax"));
    expect(max).toBeLessThan(300_000);
    await expectResults(page, indexes((i) => price(i) >= 160_000 && price(i) <= max));
  });

  test("removes a bound from the URL when its knob returns to the end", async ({ page }) => {
    await visit(page, "/en/shop?priceMin=170000&priceMax=250000");
    await expect(slider(page, "low")).toHaveAttribute("aria-valuenow", "170000");
    await slider(page, "low").focus();
    await page.keyboard.press("Home");
    await expect(page).toHaveURL(/\/en\/shop\?priceMax=250000$/);
    await slider(page, "high").focus();
    await page.keyboard.press("End");
    await expect(page).toHaveURL(/\/en\/shop$/);
  });

  test("mirrors in Persian: the low knob sits at the inline-start (right)", async ({ page }) => {
    await visit(page, "/shop?priceMin=200000&priceMax=250000");
    const low = (await slider(page, "low").boundingBox())!;
    const high = (await slider(page, "high").boundingBox())!;
    expect(low.x).toBeGreaterThan(high.x);
    await visit(page, "/en/shop?priceMin=200000&priceMax=250000");
    const lowEn = (await slider(page, "low").boundingBox())!;
    const highEn = (await slider(page, "high").boundingBox())!;
    expect(lowEn.x).toBeLessThan(highEn.x);
  });

  test("drags a knob with the pointer", async ({ page }) => {
    await visit(page, "/en/shop");
    await slider(page, "low").scrollIntoViewIfNeeded();
    const low = (await slider(page, "low").boundingBox())!;
    const track = (await page.locator("[data-slot='shop-price'] [data-orientation='horizontal']").first().boundingBox())!;
    await page.mouse.move(low.x + low.width / 2, low.y + low.height / 2);
    await page.mouse.down();
    await page.mouse.move(track.x + track.width / 2, low.y + low.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect(page).toHaveURL(/priceMin=\d+$/);
    const min = Number(new URL(page.url()).searchParams.get("priceMin"));
    expect(min).toBeGreaterThan(200_000);
    expect(min % 10_000).toBe(0);
  });
});

test.describe("the sort control", () => {
  const sortButton = (page: Page) => page.locator("[data-slot='shop-sort']");

  test("lists the seven sorts and defaults to Newest", async ({ page }) => {
    await visit(page, "/en/shop");
    await expect(sortButton(page)).toHaveText("Newest");
    await sortButton(page).click();
    const items = page.getByRole("menuitemradio");
    await expect(items).toHaveText(["Suggested", "Popular", "Best seller", "Cheapest", "Most expensive", "Newest", "Oldest"]);
    await expect(page.getByRole("menuitemradio", { name: "Newest" })).toHaveAttribute("aria-checked", "true");
  });

  test("changes the sort by keyboard, replaces the history entry and reloads from the first batch", async ({ page }) => {
    await visit(page, "/en/shop");
    const before = await page.evaluate(() => history.length);
    await sortButton(page).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitemradio", { name: "Oldest" }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/sort=oldest$/);
    await expect(sortButton(page)).toHaveText("Oldest");
    await expect(cards(page).first().locator("h2")).toHaveText(nameOf(COUNT - 1));
    expect(await page.evaluate(() => history.length)).toBe(before);
    await expect(sortButton(page)).toBeFocused();
  });

  test("keeps the filters and drops the parameter when Newest is chosen again", async ({ page }) => {
    await visit(page, "/en/shop?sort=cheapest&gender=unisex");
    await sortButton(page).click();
    await page.getByRole("menuitemradio", { name: "Newest" }).click();
    await expect(page).toHaveURL(/\/en\/shop\?gender=unisex$/);
  });

  test("shows the sort names in Persian", async ({ page }) => {
    await visit(page, "/shop?sort=bestseller");
    await expect(sortButton(page)).toHaveText("پرفروش");
    await sortButton(page).click();
    await expect(page.getByRole("menuitemradio")).toHaveText(["پیشنهادی", "محبوب", "پرفروش", "ارزان‌ترین", "گران‌ترین", "جدیدترین", "قدیمی‌ترین"]);
  });
});

test.describe("accessibility of the filters", () => {
  for (const [locale, path] of [["fa", "/shop"], ["en", "/en/shop"]] as const) {
    for (const scheme of ["light", "dark"] as const) {
      test(`has no automated accessibility violations with a selection and the sort menu open (${locale}, ${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await visit(page, path);
        const label = (fa: string, en: string) => (locale === "fa" ? fa : en);
        await chip(page, label("زنانه", "Women")).click();
        await chip(page, label("سرد", "Cold")).click();
        await chip(page, label("وانیل", "Vanilla")).click();
        await chip(page, label("شاپ ای‌تو‌ای دو", "Shop E2E Two")).click();
        await rail(page).getByRole("switch").click();
        await expect(page).toHaveURL(/available=1/);
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
        const closed = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
        expect(closed.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
        await page.locator("[data-slot='shop-sort']").click();
        await expect(page.getByRole("menuitemradio").first()).toBeVisible();
        const open = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
        expect(open.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
      });
    }
  }
});
