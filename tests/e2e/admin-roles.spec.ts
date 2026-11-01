import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The admin Roles pages through the real server (admin-roles spec): the list, the permission editor
// (group navigation with counts, prerequisite switching, bulk buttons), the super role and the
// view-only states, the self-edit confirm, members and the delete refusal, and axe in both locales,
// both colour schemes and two screen sizes.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `e2erole${Date.now()}`;
const MANAGER = "+989125550341";
const VIEWER = "+989125550342";
let manager: AdminAccount;
let viewer: AdminAccount;
let superAdmin: AdminAccount;
let outsider: AdminAccount;
let pool: pg.Pool;
const ids: Record<string, string> = {};
const userIds: string[] = [];

const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];
const keysOf = async (roleId: string) => (await q("SELECT permission_key FROM role_permissions WHERE role_id = $1 ORDER BY permission_key", [roleId])).map((r) => r.permission_key as string);

test.beforeAll(async () => {
  manager = await createAdminAccount(MANAGER, { permissions: ["view-roles", "manage-roles", "view-users", "view-products"] });
  viewer = await createAdminAccount(VIEWER, { permissions: ["view-roles"] });
  superAdmin = await createAdminAccount("+989125550343");
  outsider = await createAdminAccount("+989125550344", { permissions: ["view-orders"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  ids.managerRole = String((await q("SELECT id FROM roles WHERE name = $1", [`e2e-${MANAGER}`]))[0]!.id);
  ids.superRole = String((await q("SELECT id FROM roles WHERE is_super"))[0]!.id);
  const role = async (key: string, name: string, perms: string[]) => {
    ids[key] = String((await q("INSERT INTO roles (name) VALUES ($1) RETURNING id", [name]))[0]!.id);
    for (const permission of perms) await q("INSERT INTO role_permissions (role_id, permission_key) VALUES ($1, $2)", [ids[key], permission]);
  };
  await role("support", `Support ${TAG}`, ["view-users", "edit-users"]);
  await role("held", `Held ${TAG}`, ["view-orders"]);
  await role("spare", `Spare ${TAG}`, ["view-wallets"]);
  const member = await q("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name) VALUES ('+989170000341', now(), $1, 'Member') RETURNING id", [`${TAG}Nia`]);
  userIds.push(String(member[0]!.id));
  await q("INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)", [userIds[0], ids.held]);
});
test.afterAll(async () => {
  await q("DELETE FROM user_roles WHERE user_id = ANY($1)", [userIds]);
  await q("DELETE FROM roles WHERE name LIKE $1", [`%${TAG}%`]);
  await q("DELETE FROM users WHERE id = ANY($1)", [userIds]);
  await pool?.end();
  for (const account of [manager, viewer, superAdmin, outsider]) await account?.cleanup();
});

const rows = (page: Page) => page.locator("tbody tr");
const row = (page: Page, text: string) => rows(page).filter({ hasText: text });
const sw = (page: Page, name: string) => page.getByRole("switch", { name, exact: true });
const switches = (page: Page) => page.locator('[data-slot="permission-editor"]').getByRole("switch");
const group = (page: Page, id: string) => page.locator(`[data-group="${id}"]`);

test("the list: the super role first with its badge and 39 of 39, counts, search, and New role only for a manager", async ({ page }) => {
  await manager.signIn(page);
  await gotoHydrated(page, "/en/admin/roles");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Roles");
  await expect(rows(page).first()).toContainText("Super admin");
  await expect(rows(page).first().locator('[data-slot="badge"]')).toHaveText("Super admin");
  await expect(rows(page).first()).toContainText("39 of 39");
  await expect(page.getByRole("columnheader")).toHaveText(["Name", "Permissions", "Members", "Last updated"]);
  await expect(page.locator('[data-slot="new-role"]')).toBeVisible();

  await page.getByRole("searchbox", { name: "Search roles" }).fill(TAG.toUpperCase());
  await expect(page).toHaveURL(/q=/);
  await expect(rows(page)).toHaveCount(3);
  await expect(row(page, `Held ${TAG}`)).toContainText("1 of 39");
  await expect(row(page, `Held ${TAG}`).getByRole("cell").nth(2)).toHaveText("1");
  await expect(row(page, `Support ${TAG}`)).toContainText("2 of 39");
  await expect((await rows(page).allTextContents()).map((text) => text.split(" ")[0])).toEqual(["Held", "Spare", "Support"]); // alphabetical
  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await expect(page).toHaveURL(/\/en\/admin\/roles$/);
  await rows(page).first().getByRole("cell").nth(1).click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/roles/${ids.superRole}$`));

  await viewer.signIn(page);
  await gotoHydrated(page, "/en/admin/roles");
  await expect(rows(page).first()).toBeVisible();
  await expect(page.locator('[data-slot="new-role"]')).toHaveCount(0);
});

test("the editor: group counts, ticking a permission ticks what it needs, and a needed one cannot be turned off", async ({ page }) => {
  await manager.signIn(page);
  await gotoHydrated(page, `/en/admin/roles/${ids.spare}`);
  await expect(page.getByLabel("Role name")).toHaveValue(`Spare ${TAG}`);
  await expect(page.locator('[data-slot="permission-groups"] button')).toHaveCount(8);
  await expect(group(page, "users")).toHaveAttribute("aria-current", "true");
  await expect(group(page, "users").locator('[data-slot="group-count"]')).toHaveText("0/6");
  await expect(group(page, "money").locator('[data-slot="group-count"]')).toHaveText("1/7");

  await group(page, "products").click();
  await expect(group(page, "products")).toHaveAttribute("aria-current", "true");
  await sw(page, "Change prices").click();
  await expect(sw(page, "Change prices")).toBeChecked();
  await expect(sw(page, "Edit products")).toBeChecked();
  await expect(sw(page, "View products")).toBeChecked();
  await expect(group(page, "products").locator('[data-slot="group-count"]')).toHaveText("3/9");
  // Both needers block View products; Edit products is needed by Change prices.
  await expect(sw(page, "View products")).toBeDisabled();
  await expect(sw(page, "Edit products")).toBeDisabled();
  await expect(page.locator('[data-permission="view-products"] [data-slot="needed-by"]')).toHaveText("Can't turn off: needed by Edit products, Change prices");
  await expect(page.locator('[data-permission="edit-products"] [data-slot="needed-by"]')).toHaveText("Can't turn off: needed by Change prices");
  await sw(page, "Change prices").click();
  await expect(sw(page, "Edit products")).toBeEnabled();
  await sw(page, "Edit products").click();
  await expect(sw(page, "View products")).toBeEnabled();

  // Allow all, then Clear group.
  await page.locator('[data-slot="group-bulk"]').click();
  await expect(group(page, "products").locator('[data-slot="group-count"]')).toHaveText("9/9");
  await expect(page.locator('[data-slot="group-bulk"]')).toHaveText("Clear group");
  await page.locator('[data-slot="group-bulk"]').click();
  await expect(group(page, "products").locator('[data-slot="group-count"]')).toHaveText("0/9");
  // Allow all in Payments and wallets also switches on View orders, which the refund permissions need.
  await group(page, "money").click();
  await page.locator('[data-slot="group-bulk"]').click();
  await group(page, "orders").click();
  await expect(sw(page, "View orders")).toBeChecked();
  await expect(sw(page, "View orders")).toBeDisabled();
  await expect(page.locator('[data-permission="view-orders"] [data-slot="needed-by"]')).toContainText("Issue refunds");
  // Clearing Orders keeps View orders while a refund permission is on, and drops the rest.
  await page.locator('[data-slot="group-bulk"]').click(); // allow all in Orders
  await expect(sw(page, "Fulfil orders")).toBeChecked();
  await expect(page.locator('[data-slot="group-bulk"]')).toHaveText("Clear group");
  await page.locator('[data-slot="group-bulk"]').click();
  await expect(sw(page, "View orders")).toBeChecked();
  await expect(sw(page, "Fulfil orders")).not.toBeChecked();
  expect(await keysOf(ids.spare)).toEqual(["view-wallets"]); // nothing was saved

  // Reset returns to the stored role.
  await page.getByRole("button", { name: "Reset" }).click();
  await group(page, "money").click();
  await expect(group(page, "money").locator('[data-slot="group-count"]')).toHaveText("1/7");
});

test("create: validation, a duplicate name, the prerequisites saved, then the role page opens", async ({ page }) => {
  await manager.signIn(page);
  await gotoHydrated(page, "/en/admin/roles/new");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("New role");
  await expect(page.getByRole("button", { name: "Save role" })).toBeDisabled();
  await page.getByLabel("Role name").fill("a");
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "at least 2 characters" })).toBeVisible();
  await page.getByLabel("Role name").fill(` support ${TAG.toLowerCase()} `);
  await group(page, "products").click();
  await sw(page, "Change images").click();
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "already exists" })).toBeVisible();

  const fresh = `Fresh ${TAG}`;
  await page.getByLabel("Role name").fill(fresh);
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(page.locator("[data-sonner-toast]").first()).toContainText("Role created");
  await expect(page).toHaveURL(/\/en\/admin\/roles\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(fresh);
  const [stored] = await q("SELECT id FROM roles WHERE name = $1", [fresh]);
  expect(await keysOf(String(stored!.id))).toEqual(["edit-products", "manage-product-images", "view-products"]);
  ids.fresh = String(stored!.id);
});

test("edit: save writes the changes, a rename shows in the heading, and a stale save reloads the role", async ({ page }) => {
  await manager.signIn(page);
  await gotoHydrated(page, `/en/admin/roles/${ids.support}`);
  await group(page, "users").click();
  await sw(page, "Disable and re-enable users").click();
  await page.getByLabel("Role name").fill(`Care ${TAG}`);
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(page.locator("[data-sonner-toast]").first()).toContainText("Role saved");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Care ${TAG}`);
  expect(await keysOf(ids.support)).toEqual(["disable-users", "edit-users", "view-users"]);
  await expect(page.getByRole("button", { name: "Save role" })).toBeDisabled(); // nothing left to save

  await q("UPDATE roles SET name = $2, updated_at = now() WHERE id = $1", [ids.support, `Care2 ${TAG}`]); // someone else saved first
  await page.getByLabel("Role name").fill(`Care3 ${TAG}`);
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(page.locator("[data-sonner-toast]").first()).toContainText("changed by someone else");
  await expect(page.getByLabel("Role name")).toHaveValue(`Care2 ${TAG}`);
});

test("the super role: every switch on and disabled, its note, and no Save, Reset or Delete", async ({ page }) => {
  await superAdmin.signIn(page);
  await gotoHydrated(page, `/en/admin/roles/${ids.superRole}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Super admin");
  await expect(page.locator('[data-slot="super-note"]')).toHaveText("The Super admin role always has every permission. It cannot be renamed, reduced or deleted.");
  await expect(page.getByLabel("Role name")).toBeDisabled();
  await expect(switches(page)).toHaveCount(6); // the first group's rows
  for (const swtch of await switches(page).all()) {
    await expect(swtch).toBeChecked();
    await expect(swtch).toBeDisabled();
  }
  await expect(group(page, "money").locator('[data-slot="group-count"]')).toHaveText("7/7");
  await expect(page.locator('[data-slot="group-bulk"]')).toBeDisabled();
  await expect(page.locator('[data-slot="role-footer"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Save role|Reset|Delete role/ })).toHaveCount(0);
});

test("an admin who may only view roles sees everything disabled, with the note and no footer", async ({ page }) => {
  await viewer.signIn(page);
  await gotoHydrated(page, `/en/admin/roles/${ids.held}`);
  await expect(page.locator('[data-slot="view-only-note"]')).toHaveText("You can view roles but not change them.");
  await expect(page.getByLabel("Role name")).toBeDisabled();
  for (const swtch of await switches(page).all()) await expect(swtch).toBeDisabled();
  await expect(page.locator('[data-slot="group-bulk"]')).toBeDisabled();
  await expect(page.locator('[data-slot="role-footer"]')).toHaveCount(0);
  await group(page, "orders").click(); // reading still works
  await expect(sw(page, "View orders")).toBeChecked();
  expect((await page.goto("/en/admin/roles/new"))?.status()).toBe(404);
});

test("members link to their user page; deleting a held role is refused with the message, an unheld one is deleted", async ({ page }) => {
  await manager.signIn(page);
  await gotoHydrated(page, `/en/admin/roles/${ids.held}`);
  const member = page.locator('[data-slot="role-member"]');
  await expect(member).toHaveCount(1);
  await expect(member).toContainText(`${TAG}Nia Member`);
  await expect(member.locator("[dir=ltr]")).toHaveText("0917 000 0341");
  await expect(member.getByRole("link")).toHaveAttribute("href", `/en/admin/users/${userIds[0]}`);
  await expect(page.getByText("Roles are given to people from their user page")).toBeVisible();

  await page.getByRole("button", { name: "Delete role" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.locator('[data-slot="delete-blocked"]')).toHaveText("Can't delete: 1 admin holds this role. Remove it from them first.");
  expect(await q("SELECT 1 FROM roles WHERE id = $1", [ids.held])).toHaveLength(1);

  await gotoHydrated(page, `/en/admin/roles/${ids.fresh}`);
  await page.getByRole("button", { name: "Delete role" }).click();
  await expect(page.getByRole("alertdialog")).toContainText(`Delete Fresh ${TAG}?`);
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.locator("[data-sonner-toast]").first()).toContainText("Role deleted");
  await expect(page).toHaveURL(/\/en\/admin\/roles$/);
  expect(await q("SELECT 1 FROM roles WHERE id = $1", [ids.fresh])).toEqual([]);
});

test("saving a role the admin holds asks before removing their own access, lists it, and refreshes their session after", async ({ page }) => {
  await manager.signIn(page);
  await gotoHydrated(page, `/en/admin/roles/${ids.managerRole}`);
  await group(page, "roles").click();
  await sw(page, "Manage roles").click();
  await page.getByRole("button", { name: "Save role" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Remove your own access?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-slot="own-access-list"] li')).toHaveText(["Manage roles"]);
  await dialog.getByRole("button", { name: "Keep editing" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await keysOf(ids.managerRole)).toContain("manage-roles"); // nothing was saved

  await page.getByRole("button", { name: "Save role" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Save anyway" }).click();
  await expect(page.locator("[data-sonner-toast]").first()).toContainText("Role saved");
  expect(await keysOf(ids.managerRole)).not.toContain("manage-roles");
  // The session was refreshed: the page now reads as view-only without a reload.
  await expect(page.locator('[data-slot="view-only-note"]')).toBeVisible();
  await expect(page.locator('[data-slot="role-footer"]')).toHaveCount(0);
});

test("an unknown role shows the not-found message, and the pages answer the admin 404 without view-roles", async ({ page }) => {
  await superAdmin.signIn(page);
  await gotoHydrated(page, "/en/admin/roles/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b");
  await expect(page.locator('[data-slot="role-not-found"]')).toContainText("Role not found");
  await outsider.signIn(page);
  for (const path of ["/en/admin/roles", `/en/admin/roles/${ids.held}`, "/en/admin/roles/new"]) expect((await page.goto(path))?.status(), path).toBe(404);
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the list, the editor, the super role and a delete confirm pass axe`, async ({ page }) => {
        test.setTimeout(120_000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        const prefix = locale === "en" ? "/en" : "";
        const scan = async (name: string) => {
          await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
          expect(await page.evaluate(() => document.documentElement.classList.contains("dark")), `${name} scheme`).toBe(scheme === "dark");
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name} page overflow`).toBeLessThanOrEqual(0);
          const results = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
          expect(results.violations.map((v) => `${name} — ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
        };
        await superAdmin.signIn(page);
        await gotoHydrated(page, `${prefix}/admin/roles`);
        await expect(rows(page).first()).toBeVisible();
        await scan("list");
        await gotoHydrated(page, `${prefix}/admin/roles/${ids.superRole}`);
        await expect(page.locator('[data-slot="super-note"]')).toBeVisible();
        await scan("super role");
        await gotoHydrated(page, `${prefix}/admin/roles/${ids.spare}`);
        await expect(page.locator('[data-slot="permission-editor"]')).toBeVisible();
        await scan("editor");
        await page.locator('[data-group="money"]').click();
        await scan("editor, another group");
        await page.getByRole("button", { name: locale === "fa" ? "حذف نقش" : "Delete role" }).click();
        await expect(page.getByRole("alertdialog")).toBeVisible();
        await scan("delete confirm");
        await page.keyboard.press("Escape");
        await gotoHydrated(page, `${prefix}/admin/roles/${ids.held}`);
        await expect(page.locator('[data-slot="role-member"]')).toBeVisible();
        await scan("role with members");
      });
    }
  }
}
