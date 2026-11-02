import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { openSignedIn, removeTestAccount } from "./support/profile-session";

// Profile slice 21: the `@cross-browser` subset, run in Chromium, Firefox and WebKit
// (`just test-e2e-cross-browser`): the profile navigation, a dialog and a drawer, the pill carousel
// and a top-up through the mock gateway. Needs the dev server with NUXT_SMS_PROVIDER=mock.
const PHONE = "+989125550291";
const DESKTOP = { width: 1440, height: 900 };
const PHONE_VIEW = { width: 390, height: 844 };

test.describe.configure({ mode: "serial" });
test.beforeEach(() => removeTestAccount(PHONE));
test.afterAll(() => removeTestAccount(PHONE));

const dialog = (page: Page) => page.locator('[data-slot="responsive-dialog"]');

test("the profile navigation reaches every section and marks the active one @cross-browser", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await openSignedIn(page, PHONE, "/en/profile");
  const nav = page.locator('[data-slot="profile-nav"][data-variant="sidebar"]');
  for (const [path, title] of [["/en/profile/addresses", "Addresses"], ["/en/profile/wallet", "Wallet"], ["/en/profile/favorites", "Favorites"], ["/en/profile", "Account"]] as const) {
    await nav.locator(`a[href="${path}"]`).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.locator("h1")).toHaveText(title);
    await expect(nav.locator(`a[href="${path}"]`)).toHaveAttribute("aria-current", "page");
  }
});

test("a dialog opens, traps focus, closes with Escape and returns focus @cross-browser", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await openSignedIn(page, PHONE, "/en/profile/wallet");
  const opener = page.locator('[data-slot="wallet-add-balance"]');
  await opener.click();
  await expect(dialog(page)).toHaveAttribute("data-mode", "dialog");
  await expect(dialog(page).locator('input[name="amount"]')).toBeFocused();
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[data-slot="responsive-dialog"]')))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("below lg the same form is a bottom drawer that works the same way @cross-browser", async ({ page }) => {
  await page.setViewportSize(PHONE_VIEW);
  await openSignedIn(page, PHONE, "/profile/wallet");
  await page.locator('[data-slot="wallet-add-balance"]').click();
  await expect(dialog(page)).toHaveAttribute("data-mode", "drawer");
  const box = await dialog(page).boundingBox();
  expect(box!.y + box!.height).toBeGreaterThan(PHONE_VIEW.height - 2);
  await dialog(page).locator('input[name="amount"]').fill("5000");
  await expect(dialog(page).locator('input[name="amount"]')).toHaveValue("۵٬۰۰۰");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
});

test("the pill row under the logo bar scrolls horizontally and keeps the active pill in view @cross-browser", async ({ page }) => {
  await page.setViewportSize(PHONE_VIEW);
  await openSignedIn(page, PHONE, "/en/profile/favorites");
  const row = page.locator('[data-slot="profile-nav"][data-variant="pills"]');
  await expect(row).toBeVisible();
  const active = row.locator('a[aria-current="page"]');
  await expect(active).toBeVisible();
  const inView = async () => {
    const rowBox = (await row.boundingBox())!;
    const pill = (await active.boundingBox())!;
    return pill.x >= rowBox.x - 1 && pill.x + pill.width <= rowBox.x + rowBox.width + 1;
  };
  await expect.poll(inView).toBe(true);
  // A drag moves the row: from the first section, the last pill starts off screen and a pointer drag brings it closer.
  await page.goto("/en/profile");
  await expect(row).toBeVisible();
  const last = row.locator('a[href="/en/profile/favorites"]');
  await expect(last).toBeAttached();
  await page.waitForTimeout(500);
  const before = (await last.boundingBox())!;
  expect(before.x + before.width).toBeGreaterThan(PHONE_VIEW.width);
  const rowBox = (await row.boundingBox())!;
  const y = rowBox.y + rowBox.height / 2;
  await page.mouse.move(300, y);
  await page.mouse.down();
  for (let step = 1; step <= 12; step += 1) await page.mouse.move(300 - step * 20, y);
  await page.mouse.up();
  await expect.poll(async () => (await last.boundingBox())!.x).toBeLessThan(before.x - 40);
});

test("a top-up goes through the mock gateway and credits the wallet @cross-browser", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await openSignedIn(page, PHONE, "/en/profile/wallet");
  await page.locator('[data-slot="wallet-add-balance"]').click();
  await dialog(page).locator('input[name="amount"]').pressSequentially("150000");
  await expect(dialog(page).locator('input[name="amount"]')).toHaveValue("150,000");
  await dialog(page).locator('[data-slot="wallet-topup-continue"]').click();
  await page.waitForURL(/\/dev\/mock-gateway\/MOCK-/, { timeout: 20_000 });
  await page.getByRole("button", { name: "Pay successfully" }).click();
  await gotoHydratedAfterReturn(page);
  await expect(page.locator('[data-slot="wallet-topup-notice"]')).toHaveAttribute("data-outcome", "succeeded");
  await expect(page.locator('[data-slot="wallet-spendable"]')).toHaveText("150,000 Toman");
  await expect(page.locator('[data-slot="wallet-transaction"]')).toHaveCount(1);
});

async function gotoHydratedAfterReturn(page: Page) {
  await page.waitForURL(/\/en\/profile\/wallet/);
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
}
