import { ADMIN_NAV } from "../../shared/constants/admin-nav";
import { PERMISSION_KEYS } from "../../shared/constants/permissions";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// Admin menu with a page behind every declared destination (admin-shell spec, "Shell with
// placeholders"). Needs the dev server with the mock SMS adapter and a local database.
test.describe.configure({ mode: "serial" });

const SUPER_PHONE = "+989125550188";
const LIMITED_PHONE = "+989125550189";
let superAdmin: AdminAccount;
let ordersOnly: AdminAccount;

test.beforeAll(async () => {
  superAdmin = await createAdminAccount(SUPER_PHONE);
  ordersOnly = await createAdminAccount(LIMITED_PHONE, { permissions: ["view-orders"] });
});
test.afterAll(async () => {
  await superAdmin?.cleanup();
  await ordersOnly?.cleanup();
});

for (const [prefix, dir] of [["", "rtl"], ["/en", "ltr"]] as const) {
  test(`a super admin sees all ${ADMIN_NAV.length} menu items and each opens its page (${prefix || "fa"})`, async ({ page }) => {
    await superAdmin.signIn(page);
    await gotoHydrated(page, `${prefix}/admin`);
    await expect(page.locator("html")).toHaveAttribute("dir", dir);
    const menu = page.locator('[data-slot="sidebar-menu"] a');
    await expect(menu).toHaveCount(ADMIN_NAV.length);
    await expect(page.locator('[data-slot="sidebar-group-label"]')).toHaveCount(5);

    for (const item of ADMIN_NAV.filter((entry) => entry.permission)) {
      const response = await page.goto(`${prefix}${item.path}`);
      expect(response?.status(), item.path).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    }
  });
}

test("Import is the last Catalog item, only for import-catalog, and its page is the 404 without the key", async ({ page }) => {
  const hand = ["view-products", "create-products", "edit-products", "publish-products", "manage-product-prices", "manage-product-images", "manage-brands", "manage-scent-notes", "manage-occasions"] as const;
  const noKey = await createAdminAccount("+989125550190", { permissions: [...hand] });
  const withKey = await createAdminAccount("+989125550191", { permissions: ["view-products", "import-catalog"] });
  try {
    await noKey.signIn(page);
    await gotoHydrated(page, "/en/admin");
    await expect(page.locator('[data-slot="sidebar-menu"] a').filter({ hasText: "Import" })).toHaveCount(0);
    expect((await page.goto("/en/admin/import"))?.status()).toBe(404);
    await page.context().clearCookies();

    await withKey.signIn(page);
    await gotoHydrated(page, "/en/admin");
    const links = page.locator('[data-slot="sidebar-menu"] a');
    await expect(links.last()).toHaveText(/Import/);
    await links.last().click();
    await expect(page).toHaveURL(/\/en\/admin\/import$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Import catalog");
    await gotoHydrated(page, "/admin/import");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("وارد کردن کاتالوگ");
  } finally {
    await noKey.cleanup();
    await withKey.cleanup();
  }
});

test("an admin without a permission neither sees the item nor reaches its page", async ({ page }) => {
  await ordersOnly.signIn(page);
  await gotoHydrated(page, "/en/admin");
  const menu = page.locator('[data-slot="sidebar-menu"] a');
  await expect(menu).toHaveCount(2);
  await expect(menu.filter({ hasText: "Orders" })).toHaveCount(1);
  expect((await page.goto("/en/admin/orders"))?.status()).toBe(200);
  expect((await page.goto("/en/admin/roles"))?.status()).toBe(404);
  expect(PERMISSION_KEYS).toContain("view-orders");
});
