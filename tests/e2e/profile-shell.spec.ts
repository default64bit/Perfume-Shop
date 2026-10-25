import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { gotoHydrated } from "./support/page";
import { openSignedIn, removeTestAccount } from "./support/profile-session";

// Profile slice 3: the shell, its section navigation and the phone-width pill carousel. Needs the
// dev server with NUXT_SMS_PROVIDER=mock (test mode returns the code); the spec signs in through the
// API (`support/profile-session.ts`) and removes its own user.

const PHONE = "+989125550230";
const DESKTOP = { width: 1440, height: 900 };
const PHONE_VIEW = { width: 390, height: 844 };

test.describe.configure({ mode: "serial" });
test.beforeEach(() => removeTestAccount(PHONE));
test.afterAll(() => removeTestAccount(PHONE));

const prefixOf = (locale: "fa" | "en") => (locale === "en" ? "/en" : "");
const LABELS = {
  en: ["Account", "Addresses", "Wallet", "Orders", "Favorites"],
  fa: ["حساب کاربری", "نشانی‌ها", "کیف پول", "سفارش‌ها", "علاقه‌مندی‌ها"],
};
const SLUGS = ["", "/addresses", "/wallet", "/orders", "/favorites"];

/** Signs in through the API (the form has its own spec), then opens the wanted profile path. */
async function openProfile(page: Page, locale: "fa" | "en", suffix = "") {
  const prefix = prefixOf(locale);
  await openSignedIn(page, PHONE, `${prefix}/profile${suffix}`);
  await expect(page).toHaveURL(new RegExp(`${prefix}/profile${suffix}$`));
  await expect(page.locator('[data-page="profile"]')).toBeVisible();
}
const nav = (page: Page) => page.locator('[data-slot="profile-nav"]');
const link = (page: Page, index: number) => nav(page).locator(`a[data-section]`).nth(index);
const inView = async (page: Page, index: number) => {
  const box = (await link(page, index).boundingBox())!;
  const width = page.viewportSize()!.width;
  return box.x >= 0 && box.x + box.width <= width;
};
const axe = (page: Page) => new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();

test("a guest opening the profile is sent to sign-in and lands back on it afterwards", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await gotoHydrated(page, "/en/profile/wallet");
  await expect(page).toHaveURL(/\/en\/sign-in\?redirect=(%2F|\/)en(%2F|\/)profile(%2F|\/)wallet$/);
  await expect(page.locator('[data-page="profile"]')).toHaveCount(0);
});

for (const locale of ["en", "fa"] as const) {
  const prefix = prefixOf(locale);

  test.describe(`profile shell at 1440 px (${locale})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(DESKTOP);
    });

    test("shows the sidebar card with the five sections beside one h1, and every link works", async ({ page }) => {
      await openProfile(page, locale);
      await expect(page.locator('[data-slot="mobile-tab-bar"]')).toHaveCount(0);
      await expect(nav(page)).toHaveCount(1);
      await expect(nav(page)).toHaveAttribute("data-variant", "sidebar");
      await expect(nav(page).locator("a")).toHaveText(LABELS[locale]);
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.locator("h1")).toHaveText(LABELS[locale][0]!);
      await expect(page.locator('[data-slot="profile-helper"]')).toHaveCount(0);

      // The sidebar is at inline-start: left of the content in LTR, right of it in RTL.
      const side = (await nav(page).boundingBox())!;
      const content = (await page.locator("h1").boundingBox())!;
      if (locale === "en") expect(side.x + side.width).toBeLessThanOrEqual(content.x);
      else expect(content.x + content.width).toBeLessThanOrEqual(side.x);

      for (const index of [1, 2, 4, 0]) {
        await link(page, index).click();
        await expect(page).toHaveURL(new RegExp(`${prefix}/profile${SLUGS[index]}$`));
        await expect(page.locator("h1")).toHaveText(LABELS[locale][index]!);
        await expect(nav(page).locator('a[aria-current="page"]')).toHaveCount(1);
        await expect(link(page, index)).toHaveAttribute("aria-current", "page");
        await expect(page.locator('[data-slot="profile-helper"]')).toHaveCount(index === 0 ? 0 : 1);
      }
    });

    test("marks the active row as the inverse pill and no header item active", async ({ page }) => {
      await openProfile(page, locale, "/wallet");
      const active = link(page, 2);
      const bg = await active.evaluate((node) => getComputedStyle(node).backgroundColor);
      const inactive = await link(page, 1).evaluate((node) => getComputedStyle(node).backgroundColor);
      expect(bg).not.toBe(inactive);
      await expect(page.locator('[data-slot="site-header"] [aria-current="page"]')).toHaveCount(0);
    });

    test("every item is reachable by keyboard", async ({ page }) => {
      await openProfile(page, locale);
      await link(page, 0).focus();
      for (let index = 1; index < 5; index += 1) {
        await page.keyboard.press("Tab");
        await expect(link(page, index)).toBeFocused();
      }
    });

    test("Orders keeps its link and opens its own page inside the profile shell", async ({ page }) => {
      await openProfile(page, locale);
      await expect(link(page, 3)).toHaveAttribute("href", `${prefix}/profile/orders`);
      const response = await page.goto(`${prefix}/profile/orders`);
      expect(response?.status()).toBe(200);
      await expect(page.locator('[data-page="profile"]')).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      // Following the link in the app lands on the same page.
      await openProfileFromClient(page, prefix);
    });

    test("is private, uncached and noindex", async ({ page }) => {
      await openProfile(page, locale);
      const response = await page.request.get(`${prefix}/profile/wallet`);
      expect(response.headers()["cache-control"]).toContain("no-store");
      expect(response.headers()["x-robots-tag"]).toContain("noindex");
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    });

    test("has no axe violations on any section", async ({ page }) => {
      await openProfile(page, locale);
      for (const slug of ["", "/addresses", "/wallet", "/favorites"]) {
        await gotoHydrated(page, `${prefix}/profile${slug}`);
        await expect(page.locator("h1")).toBeVisible();
        expect((await axe(page)).violations.map((violation) => violation.id), slug).toEqual([]);
      }
    });
  });

  test.describe(`profile shell at 390 px (${locale})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(PHONE_VIEW);
    });

    test("shows a sticky pill row under the logo bar, Wallet active and in view, Profile tab active", async ({ page }) => {
      await openProfile(page, locale, "/wallet");
      await expect(nav(page)).toHaveCount(1);
      await expect(nav(page)).toHaveAttribute("data-variant", "pills");
      await expect(nav(page).locator("a")).toHaveText(LABELS[locale]);
      await expect(link(page, 2)).toHaveAttribute("aria-current", "page");
      await expect.poll(() => inView(page, 2)).toBe(true);
      await expect(page.locator('[data-slot="mobile-tab-bar"] a[aria-current="page"]')).toHaveAttribute("href", `${prefix}/profile`);
      await expect(page.locator('[data-slot="mobile-top-bar"]')).toBeVisible();

      // Stays under the logo bar while the page scrolls.
      await page.evaluate(() => {
        const spacer = document.createElement("div");
        spacer.style.height = "3000px";
        document.querySelector('[data-page="profile"]')!.append(spacer);
      });
      await page.evaluate(() => window.scrollTo(0, 800));
      const top = await nav(page).evaluate((node) => node.getBoundingClientRect().top);
      expect(Math.round(top)).toBe(60);
    });

    test("scrolls the active pill into view on load and on route change", async ({ page }) => {
      await openProfile(page, locale, "/favorites");
      await expect.poll(() => inView(page, 4)).toBe(true);
      // Keyboard navigation to a pill that is off screen, then Enter: the row follows the route.
      await link(page, 0).focus();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(new RegExp(`${prefix}/profile$`));
      await expect(link(page, 0)).toHaveAttribute("aria-current", "page");
      await expect.poll(() => inView(page, 0)).toBe(true);
    });

    test("the row scrolls by touch swipe", async ({ browser }) => {
      const context = await browser.newContext({ viewport: PHONE_VIEW, hasTouch: true, isMobile: true });
      await context.setExtraHTTPHeaders({ "x-forwarded-for": `198.52.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` });
      const page = await context.newPage();
      try {
        await openProfile(page, locale);
        const before = (await link(page, 4).boundingBox())!;
        expect(before.x < 0 || before.x + before.width > PHONE_VIEW.width).toBe(true);
        const row = (await nav(page).boundingBox())!;
        const y = row.y + row.height / 2;
        // Toward the end of the row: leftwards in LTR, rightwards in RTL (the row starts at the right).
        const from = locale === "en" ? 300 : 60;
        const to = locale === "en" ? 60 : 300;
        const client = await context.newCDPSession(page);
        await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from, y }] });
        for (let step = 1; step <= 10; step += 1) {
          await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from + ((to - from) * step) / 10, y }] });
        }
        await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await expect.poll(async () => (await link(page, 4).boundingBox())!.x).not.toBe(before.x);
        const after = (await link(page, 4).boundingBox())!;
        expect(Math.abs(after.x - PHONE_VIEW.width / 2)).toBeLessThan(Math.abs(before.x - PHONE_VIEW.width / 2));
      } finally {
        await context.close();
      }
    });

    test("the row starts at the inline-start edge", async ({ page }) => {
      await openProfile(page, locale);
      const first = (await link(page, 0).boundingBox())!;
      if (locale === "en") expect(first.x).toBeLessThan(40);
      else expect(PHONE_VIEW.width - (first.x + first.width)).toBeLessThan(40);
    });

    test("has no axe violations", async ({ page }) => {
      await openProfile(page, locale, "/addresses");
      expect((await axe(page)).violations.map((violation) => violation.id)).toEqual([]);
    });
  });
}

async function openProfileFromClient(page: Page, prefix: string) {
  await gotoHydrated(page, `${prefix}/profile`);
  // Until the viewport is known both navigation sets are in the DOM; one remains afterwards.
  await expect(nav(page)).toHaveCount(1);
  await page.locator('[data-slot="profile-nav"] a[data-section="orders"]').click();
  await expect(page).toHaveURL(new RegExp(`${prefix}/profile/orders$`));
  await expect(page.locator('[data-page="profile"] [data-section="orders"] h1')).toBeVisible();
}
