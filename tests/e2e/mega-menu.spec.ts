import { expect, test } from "@playwright/test";

for (const [path, enterKey, otherKey] of [["/en", "ArrowRight", "ArrowLeft"], ["/", "ArrowLeft", "ArrowRight"]] as const) {
  test.describe(`mega menu on ${path}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(path);
    });
    const trigger = (page: import("@playwright/test").Page) => page.locator('[data-slot="navigation-menu-trigger"]');

    test("hover opens on Brands, Escape closes and returns focus to the trigger", async ({ page }) => {
      await trigger(page).hover();
      await expect(page.locator('[data-slot="mega-panel"]')).toBeVisible();
      await expect(page.locator('[data-slot="mega-rail"] button').first()).toHaveAttribute("data-active", "true");
      await page.keyboard.press("Escape");
      await expect(page.locator('[data-slot="mega-panel"]')).toHaveCount(0);
      await expect(trigger(page)).toBeFocused();
    });

    test("the rail uses logical arrows: only the inline-end arrow enters the panel", async ({ page }) => {
      await trigger(page).click();
      const rail = page.locator('[data-slot="mega-rail"] button').first();
      await rail.focus();
      await page.keyboard.press(otherKey);
      await expect(rail).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await expect(page.locator('[data-slot="mega-rail"] button').nth(1)).toBeFocused();
      await page.keyboard.press(enterKey);
      await expect(page.locator('[data-slot="mega-panel"] :is(a,button)').first()).toBeFocused();
    });

    test("the View the shop link works and closes the menu", async ({ page }) => {
      await trigger(page).click();
      await page.locator('[data-slot="mega-rail"] a').click();
      await expect(page).toHaveURL(/\/shop$/);
    });
  });
}

test("the mega menu is not rendered on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en");
  await expect(page.locator('[data-slot="mega-menu"]')).toHaveCount(0);
});
