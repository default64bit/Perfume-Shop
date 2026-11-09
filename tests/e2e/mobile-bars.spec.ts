import { expect, test } from "@playwright/test";
import { gotoHydrated } from "./support/page";

const MOBILE = { width: 390, height: 844 };

for (const path of ["/", "/en"]) {
  test.describe(`mobile bars on ${path}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(MOBILE);
    });

    test("only the mobile set is in the DOM", async ({ page }) => {
      await gotoHydrated(page, path);
      await expect(page.locator('[data-slot="mobile-top-bar"]')).toHaveCount(1);
      await expect(page.locator('[data-slot="mobile-tab-bar"]')).toHaveCount(1);
      await expect(page.locator('[data-slot="site-header"]')).toHaveCount(0);
      // The page banner landmark (section headings inside the landing are not landmarks).
      await expect(page.getByRole("banner")).toHaveCount(1);
    });

    test("the switches are in the footer, not the top bar, and work from the keyboard", async ({ page }) => {
      await gotoHydrated(page, path);
      const bar = page.locator('[data-slot="mobile-top-bar"]');
      await expect(bar.locator('[data-slot="appearance-switch"], [data-slot="language-switch-trigger"]')).toHaveCount(0);
      const footer = page.locator('[data-slot="site-footer"]');
      const theme = footer.locator('[data-slot="appearance-switch"]');
      await theme.scrollIntoViewIfNeeded();
      await theme.focus();
      const before = await page.evaluate(() => document.documentElement.classList.contains("dark"));
      await page.keyboard.press("Space");
      await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(!before);
      await expect(theme).toHaveAttribute("aria-checked", String(!before));
      const language = footer.locator('[data-slot="language-switch-trigger"]');
      await expect(language).toHaveAttribute("href", /.*/);
    });

    test("tab order mirrors in RTL and Login opens the dialog, focus returning to the tab", async ({ page }) => {
      await gotoHydrated(page, path);
      // The tabs only: the cart's visually hidden live region sits beside them.
      const tabs = page.locator('[data-slot="mobile-tab-bar"] > a, [data-slot="mobile-tab-bar"] > button');
      await expect(tabs).toHaveCount(4);
      const xs = await tabs.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().x));
      const rtl = path === "/";
      expect(xs[0]! > xs[3]!).toBe(rtl);
      await expect(tabs.nth(3)).toHaveJSProperty("tagName", "BUTTON");
      await tabs.nth(3).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(tabs.nth(3)).toBeFocused();
    });

    test("tabs link to the shop routes and an unknown page answers the normal 404", async ({ page }) => {
      await gotoHydrated(page, path);
      await expect(page.locator('[data-slot="mobile-tab-bar"]')).toHaveCount(1);
      const hrefs = await page.locator('[data-slot="mobile-tab-bar"] a').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
      const prefix = path === "/en" ? "/en" : "";
      expect(hrefs).toEqual([path === "/en" ? "/en" : "/", `${prefix}/shop`, `${prefix}/cart`]);
      const response = await page.goto(`${prefix}/no-such-page`);
      expect(response?.status()).toBe(404);
      await expect(page.locator('[data-slot="mobile-tab-bar"]')).toHaveCount(1);
      // an error page activates no tab
      await expect(page.locator('[data-slot="mobile-tab-bar"] [aria-current="page"]')).toHaveCount(0);
    });

    test("the tab bar never covers page content", async ({ page }) => {
      await gotoHydrated(page, path);
      const bar = page.locator('[data-slot="mobile-tab-bar"]');
      const footer = page.locator('[data-slot="site-footer"]');
      const padding = await footer.evaluate((node) => parseFloat(getComputedStyle(node).paddingBottom));
      // The footer ends with room for the bar: 95 px as drawn (plus the safe-area inset, 0 here).
      expect(padding).toBeGreaterThanOrEqual(95);
      // Scrolled to the very end, the footer's last row (language and theme) sits above the bar.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const settings = await footer.getByRole("group").last().boundingBox();
      const box = await bar.boundingBox();
      expect(box!.y + box!.height).toBeLessThanOrEqual(MOBILE.height);
      expect(settings!.y + settings!.height).toBeLessThanOrEqual(box!.y);
    });

    test("the tab bar steps aside while a text field has focus, so the keyboard leaves it room", async ({ page }) => {
      await gotoHydrated(page, path);
      const bar = page.locator('[data-slot="mobile-tab-bar"]');
      await expect(bar).toBeVisible();
      await page.getByRole("combobox").focus();
      await expect(bar).toBeHidden();
      await page.getByRole("combobox").blur();
      await expect(bar).toBeVisible();
    });
  });
}
