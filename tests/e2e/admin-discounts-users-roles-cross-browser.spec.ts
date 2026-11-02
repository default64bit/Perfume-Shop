import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The `@cross-browser` subset of the admin Discounts, Users and Roles effort, run in Chromium, Firefox
// and WebKit: the dialogs of the three pages open, keep focus inside, close with Escape and return focus
// to the control that opened them; and the permission editor keeps focus on the control the keyboard
// just used (a group, a switch, the Allow all button) while its selection changes around it.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial", timeout: 120_000 });

const TAG = `e2exbd${Date.now()}`;
let admin: AdminAccount;
let pool: pg.Pool;
let spareRoleId = "";
let shopperId = "";

test.beforeAll(async () => {
  admin = await createAdminAccount("+989125550351");
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  spareRoleId = String((await pool.query("INSERT INTO roles (name) VALUES ($1) RETURNING id", [`Spare ${TAG}`])).rows[0].id);
  await pool.query("INSERT INTO role_permissions (role_id, permission_key) VALUES ($1, 'view-wallets')", [spareRoleId]);
  await pool.query("INSERT INTO discount_codes (code, percentage, starts_at, ends_at) VALUES ($1, 10, now(), now() + interval '30 days')", [`${TAG}-CODE`]);
  shopperId = String((await pool.query("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name) VALUES ('+989170000351', now(), $1, 'Shopper') RETURNING id", [TAG])).rows[0].id);
});
test.afterAll(async () => {
  await pool?.query("DELETE FROM role_permissions WHERE role_id = $1", [spareRoleId]);
  await pool?.query("DELETE FROM roles WHERE id = $1", [spareRoleId]);
  await pool?.query("DELETE FROM users WHERE id = $1", [shopperId]);
  await pool?.query("DELETE FROM discount_codes WHERE code LIKE $1", [`${TAG}%`]);
  await pool?.end();
  await admin?.cleanup();
});

const dialog = (page: Page) => page.getByRole("dialog");
const insideDialog = (page: Page) => page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')));

/** Tabs forward and back through a dialog: focus never leaves it. */
async function expectFocusTrapped(page: Page) {
  await expect.poll(() => insideDialog(page)).toBe(true);
  for (let step = 0; step < 14; step += 1) {
    await page.keyboard.press("Tab");
    expect(await insideDialog(page), `Tab ${step + 1}`).toBe(true);
  }
  for (let step = 0; step < 4; step += 1) {
    await page.keyboard.press("Shift+Tab");
    expect(await insideDialog(page), `Shift+Tab ${step + 1}`).toBe(true);
  }
}

test("the New code dialog opens, traps focus, closes with Escape and returns focus to its button @cross-browser", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/discounts?q=${TAG}`);
  await expect(page.locator("tbody tr").first()).toBeVisible(); // the list has loaded, so the header button is the page's final one
  const button = page.locator('[data-slot="new-discount"]').first();
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toBeVisible();
  await expectFocusTrapped(page);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(button).toBeFocused();
});

test("the New user dialog opens, traps focus, closes with Escape and returns focus to its button @cross-browser", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/users?q=${TAG}`);
  await expect(page.locator("tbody tr").first()).toBeVisible();
  const button = page.getByRole("button", { name: "New user", exact: true });
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toBeVisible();
  await expectFocusTrapped(page);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(button).toBeFocused();
});

test("the user page's reason dialog and Edit roles dialog trap focus and return it to the button that opened them @cross-browser", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/users/${shopperId}`);
  const disable = page.getByRole("button", { name: "Disable account", exact: true });
  await disable.focus();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toBeVisible();
  await expectFocusTrapped(page);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(disable).toBeFocused();

  const makeAdmin = page.getByRole("button", { name: "Make admin", exact: true });
  await makeAdmin.focus();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toBeVisible();
  // A switch inside the dialog takes Space and keeps focus.
  const first = dialog(page).getByRole("switch").first();
  await first.focus();
  await page.keyboard.press("Space");
  await expect(first).toBeChecked();
  await expect(first).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(makeAdmin).toBeFocused();
});

test("the permission editor: a group opens with Enter, a switch toggles with Space and keeps focus, and a needed switch is locked @cross-browser", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/roles/${spareRoleId}`);
  const products = page.locator('[data-group="products"]');
  await products.focus();
  await page.keyboard.press("Enter");
  await expect(products).toHaveAttribute("aria-current", "true");
  await expect(products).toBeFocused();

  const prices = page.getByRole("switch", { name: "Change prices", exact: true });
  await prices.focus();
  await page.keyboard.press("Space");
  await expect(prices).toBeChecked();
  await expect(prices).toBeFocused();
  // Ticking Change prices ticked what it needs; those are now locked and say why.
  await expect(page.getByRole("switch", { name: "Edit products", exact: true })).toBeChecked();
  await expect(page.getByRole("switch", { name: "View products", exact: true })).toBeDisabled();
  await expect(page.locator('[data-permission="view-products"] [data-slot="needed-by"]')).toContainText("needed by");
  await page.keyboard.press("Space");
  await expect(prices).not.toBeChecked();
  await expect(prices).toBeFocused();
  // Edit products is free again; View products stays locked until Edit products is turned off too.
  const edit = page.getByRole("switch", { name: "Edit products", exact: true });
  await expect(edit).toBeEnabled();
  await expect(page.getByRole("switch", { name: "View products", exact: true })).toBeDisabled();
  await edit.focus();
  await page.keyboard.press("Space");
  await expect(edit).not.toBeChecked();
  await expect(edit).toBeFocused();
  await expect(page.getByRole("switch", { name: "View products", exact: true })).toBeEnabled();

  // Allow all keeps focus on the same button, which now offers Clear group.
  const bulk = page.locator('[data-slot="group-bulk"]');
  await bulk.focus();
  await page.keyboard.press("Enter");
  await expect(bulk).toHaveText("Clear group");
  await expect(bulk).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(bulk).toHaveText("Allow all in group");
  await expect(bulk).toBeFocused();
});
