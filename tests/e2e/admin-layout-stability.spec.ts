import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// Content that grows past the viewport makes a classic scrollbar appear and narrows the layout, which
// shifts everything sideways. The page reserves the scrollbar's space (`scrollbar-gutter: stable`), so
// switching between a short and a long tab must not move the content. Headless Chromium hides
// scrollbars by default, which would hide the bug, so this spec runs with them shown.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] }, viewport: { width: 1280, height: 900 } });

let admin: AdminAccount;
test.beforeAll(async () => {
  admin = await createAdminAccount("+989125550201");
});
test.afterAll(async () => {
  await admin?.cleanup();
});

test("switching product tabs does not shift the layout when the scrollbar appears", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/products/new");
  const layout = () =>
    page.evaluate(() => ({
      scrolls: document.scrollingElement!.scrollHeight > document.scrollingElement!.clientHeight,
      tabsLeft: Math.round(document.querySelector('[role="tablist"]')!.getBoundingClientRect().left),
      tabsWidth: Math.round(document.querySelector('[role="tablist"]')!.getBoundingClientRect().width),
    }));

  const basics = await layout();
  await page.getByRole("tab", { name: "Classification" }).click();
  await expect(page.getByRole("button", { name: "Warm" })).toBeVisible();
  const classification = await layout();
  await page.getByRole("tab", { name: "Detail rows" }).click();
  const details = await layout();

  // The Classification tab is the long one: it scrolls, the others do not, yet nothing moves.
  expect([basics.scrolls, classification.scrolls, details.scrolls]).toEqual([false, true, false]);
  expect(classification.tabsLeft).toBe(basics.tabsLeft);
  expect(classification.tabsWidth).toBe(basics.tabsWidth);
  expect(details).toMatchObject({ tabsLeft: basics.tabsLeft, tabsWidth: basics.tabsWidth });
});
