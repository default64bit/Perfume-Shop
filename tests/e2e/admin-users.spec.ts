import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The admin Users list through the real server (admin-users spec): columns, newest-first order, the
// badges and roles cell, search by name and phone, the Type, Status and Role filters and the URL, the
// states, permissions, and axe in both locales, both colour schemes and two screen sizes.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `e2eusr${Date.now()}`;
const PHONE_BASE = 9_160_000_000 + (Date.now() % 1_000_000) * 10;
let admin: AdminAccount;
let creator: AdminAccount;
let viewer: AdminAccount;
let outsider: AdminAccount;
let pool: pg.Pool;
const userIds: string[] = [];
const roleIds: string[] = [];
const phones: Record<string, string> = {};
const ids: Record<string, string> = {};
let ownDefaultAdminId: string | null = null;

async function user(key: string, given: string | null, family: string | null, options: { status?: string; createdAt?: Date } = {}) {
  const phone = `+98${PHONE_BASE + userIds.length}`;
  const row = await pool.query("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name, status, created_at) VALUES ($1, now(), $2, $3, $4, $5) RETURNING id", [
    phone,
    given,
    family,
    options.status ?? "active",
    options.createdAt ?? new Date(),
  ]);
  userIds.push(row.rows[0].id as string);
  phones[key] = phone;
  ids[key] = row.rows[0].id as string;
  return ids[key]!;
}
async function role(name: string) {
  const row = await pool.query("INSERT INTO roles (name) VALUES ($1) RETURNING id", [`${TAG} ${name}`]);
  roleIds.push(row.rows[0].id as string);
  return row.rows[0].id as string;
}
const at = (day: number) => new Date(Date.UTC(2026, 0, day, 12));

test.beforeAll(async () => {
  admin = await createAdminAccount("+989125550281");
  outsider = await createAdminAccount("+989125550282", { permissions: ["view-orders"] });
  viewer = await createAdminAccount("+989125550283", { permissions: ["view-users"] });
  creator = await createAdminAccount("+989125550284", { permissions: ["view-users", "create-users"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const alpha = await role("Alpha");
  const beta = await role("Beta");
  const gamma = await role("Gamma");
  const [superRole] = (await pool.query("SELECT id FROM roles WHERE is_super")).rows;

  await user("sara", `${TAG} Sara`, "Rad", { createdAt: at(9) });
  const mina = await user("mina", `${TAG} Mina`, "Admin", { createdAt: at(7) });
  const off = await user("off", `${TAG} Off`, "Line", { status: "disabled", createdAt: at(5) });
  const offAdmin = await user("offAdmin", `${TAG} Retired`, "Admin", { status: "disabled", createdAt: at(4) });
  await user("nameless", null, null, { createdAt: at(3) });
  // Mina holds the super role and three others: "Super admin", one more, then "+2". Retired keeps one role.
  for (const roleId of [alpha, beta, gamma, superRole.id as string]) await pool.query("INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)", [mina, roleId]);
  await pool.query("INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)", [offAdmin, alpha]);
  // Off has signed in before; Sara never has.
  await pool.query(
    "INSERT INTO auth_sessions (user_id, token_hash, created_at, last_seen_at, idle_expires_at, absolute_expires_at, revoked_at) VALUES ($1, $2, $3, $3, $3, $4, $3)",
    [off, `${TAG}`.padEnd(64, "0").slice(0, 64), at(8), at(9)],
  );
  // The shop has one default admin; borrow the real one, or create it for the run.
  const existing = await pool.query("SELECT id, phone_e164 FROM users WHERE is_default_admin");
  if (existing.rows[0]) {
    phones.default = existing.rows[0].phone_e164 as string;
  } else {
    ownDefaultAdminId = await user("default", `${TAG} Owner`, "One");
    await pool.query("UPDATE users SET is_default_admin = true WHERE id = $1", [ownDefaultAdminId]);
    await pool.query("INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)", [ownDefaultAdminId, superRole.id]);
  }
});
test.afterAll(async () => {
  await pool?.query("DELETE FROM auth_sessions WHERE user_id = ANY($1)", [userIds]);
  await pool?.query("DELETE FROM user_roles WHERE user_id = ANY($1)", [userIds]);
  await pool?.query("DELETE FROM roles WHERE id = ANY($1)", [roleIds]);
  await pool?.query("DELETE FROM users WHERE id = ANY($1)", [userIds]);
  await pool?.end();
  for (const account of [admin, outsider, viewer, creator]) await account?.cleanup();
});

const rows = (page: Page) => page.locator("tbody tr");
const local = (e164: string) => `0${e164.slice(3, 6)} ${e164.slice(6, 9)} ${e164.slice(9)}`;
const searchbox = (page: Page) => page.getByRole("searchbox", { name: "Search users" });

test("columns, newest-first order, badges, the roles cell and Never signed in", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/users?q=${TAG}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Users");
  await expect(page.getByRole("columnheader")).toHaveText(["Name", "Phone", "Type", "Roles", "Status", "Joined", "Last active"]);

  // Five accounts carry the tag (the nameless one is found by phone); newest first.
  await expect(rows(page)).toHaveCount(4);
  const [sara, mina, off, retired] = [0, 1, 2, 3].map((i) => rows(page).nth(i));
  await expect(sara!).toContainText(`${TAG} Sara Rad`);
  await expect(sara!).toContainText("Shopper");
  await expect(sara!).toContainText("Active");
  await expect(sara!).toContainText("9 Jan 2026");
  await expect(sara!).toContainText("Never signed in");
  await expect(sara!.locator("[dir=ltr]")).toHaveText(local(phones.sara!));

  await expect(mina!).toContainText(`${TAG} Mina Admin`);
  await expect(mina!).toContainText("Admin");
  await expect(mina!.getByText("Super admin")).toBeVisible();
  await expect(mina!).toContainText("+2"); // two names shown of four
  await expect(mina!).not.toContainText(`${TAG} Gamma`);

  await expect(off!).toContainText("Disabled");
  await expect(off!).not.toContainText("Never signed in");
  await expect(off!).toContainText("8 Jan 2026");
  await expect(retired!).toContainText("Disabled");
  await expect(retired!).toContainText(`${TAG} Alpha`);
  await expect(retired!).not.toContainText("+");
});

test("the viewer's own row says You, a nameless account says No name, and the default admin is badged", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/users");
  await expect(rows(page).first()).toBeVisible();
  // Each search waits for its own URL update, so the next fill never races the debounced one.
  const search = async (e164: string) => {
    const digits = local(e164).replaceAll(" ", "");
    await searchbox(page).fill(digits);
    await expect(page).toHaveURL(new RegExp(`q=${digits}`));
    await expect(rows(page)).toHaveCount(1);
  };
  await search(admin.phone);
  await expect(rows(page).first()).toContainText("You");
  await expect(rows(page).first()).toContainText("No name");

  await search(phones.nameless!);
  await expect(rows(page).first()).toContainText(local(phones.nameless!));
  await expect(rows(page).first()).toContainText("No name");
  await expect(rows(page).first()).not.toContainText("You");

  await search(phones.default!);
  await expect(rows(page).first()).toContainText("Default admin");
  await expect(rows(page).first()).toContainText("Admin");
});

test("search by name and by phone, with the Type, Status and Role filters and Clear filters in the URL", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/users?q=${TAG}`);
  await page.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "Shoppers" }).click();
  await expect(page).toHaveURL(/type=shopper/);
  await expect(rows(page)).toHaveCount(2); // Sara and Off
  await page.getByRole("combobox", { name: "Status" }).click();
  await page.getByRole("option", { name: "Disabled" }).click();
  await expect(page).toHaveURL(/status=disabled/);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText(`${TAG} Off Line`);

  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await expect(page).toHaveURL(/\/en\/admin\/users$/);
  await expect(searchbox(page)).toHaveValue("");

  // A role implies admins: the Type filter follows, and Shoppers drops the role again.
  await gotoHydrated(page, `/en/admin/users?q=${TAG}`);
  await page.getByRole("combobox", { name: "Role" }).click();
  await page.getByRole("option", { name: `${TAG} Alpha` }).click();
  await expect(page).toHaveURL(new RegExp(`type=admin&role=${roleIds[0]}|role=${roleIds[0]}.*type=admin`));
  await expect(page.getByRole("combobox", { name: "Type" })).toContainText("Admins");
  await expect(rows(page)).toHaveCount(2); // Mina and the disabled Retired
  await page.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "Shoppers" }).click();
  await expect(page).not.toHaveURL(/role=/);
  await expect(rows(page)).toHaveCount(2);

  // A name search ignores case and the Persian/Arabic letter variants; the search is in the URL too.
  await gotoHydrated(page, "/en/admin/users");
  await searchbox(page).fill(`${TAG} mina`.toUpperCase());
  await expect(page).toHaveURL(/q=/);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("Mina Admin");
});

test("invalid URL values are dropped, and a page past the end moves to the last page", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/users?type=bogus&status=bogus&role=nope&page=0");
  await expect(page.getByRole("combobox", { name: "Type" })).toContainText("All types");
  await expect(page.getByRole("combobox", { name: "Status" })).toContainText("All statuses");
  await expect(page.getByRole("combobox", { name: "Role" })).toContainText("All roles");
  await expect(rows(page).first()).toBeVisible();
  await gotoHydrated(page, "/en/admin/users?page=9999");
  await expect(page).not.toHaveURL(/page=9999/);
  await expect(rows(page).first()).toBeVisible();
});

test("a row opens the user page by id", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/users?q=${TAG}`);
  await expect(page.getByRole("link", { name: `${TAG} Sara Rad` })).toHaveAttribute("href", `/en/admin/users/${ids.sara}`);
  await rows(page).first().getByRole("cell").nth(1).click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/users/${ids.sara}$`));
});

test("the states: loading, no results and the load error with Retry", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/users?q=zzzznomatch");
  await expect(page.getByText("No users match")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).last().click();
  await expect(rows(page).first()).toBeVisible();

  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/api\/v1\/admin\/users(\?.*)?$/, async (route) => {
    await gate;
    await route.continue();
  });
  await gotoHydrated(page, "/en/admin/users");
  await expect(page.locator('[data-slot="list-loading"]')).toBeVisible();
  release();
  await expect(rows(page).first()).toBeVisible();
  await page.unrouteAll();

  let fail = true;
  await page.route(/\/api\/v1\/admin\/users(\?.*)?$/, (route) => (fail ? route.fulfill({ status: 500, json: { statusCode: 500, data: { code: "internal_error" } } }) : route.continue()));
  await gotoHydrated(page, "/en/admin/users");
  await expect(page.getByRole("alert").filter({ hasText: "Users could not be loaded." })).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(rows(page).first()).toBeVisible();
});

test("New user shows only with create-users; the page answers the admin 404 without view-users, and the API refuses the same admin", async ({ page, request }) => {
  expect((await request.get("/api/v1/admin/users")).status()).toBe(401);
  await viewer.signIn(page);
  await gotoHydrated(page, "/en/admin/users");
  await expect(rows(page).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "New user" })).toHaveCount(0);
  // The Role filter works for a viewer who cannot open the Roles pages.
  await page.getByRole("combobox", { name: "Role" }).click();
  await expect(page.getByRole("option", { name: `${TAG} Alpha` })).toBeVisible();
  await page.keyboard.press("Escape");

  await creator.signIn(page);
  await gotoHydrated(page, "/en/admin/users");
  await expect(page.getByRole("button", { name: "New user" })).toBeVisible();

  await outsider.signIn(page);
  expect((await page.goto("/en/admin/users"))?.status()).toBe(404);
  expect(await page.evaluate(async () => (await fetch("/api/v1/admin/users")).status)).toBe(403);
  expect(await page.evaluate(async () => (await fetch("/api/v1/admin/options/roles")).status)).toBe(403);
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the list passes axe, in the right direction; the table scrolls inside itself`, async ({ page }) => {
        test.setTimeout(90_000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await admin.signIn(page);
        await gotoHydrated(page, `${locale === "en" ? "/en" : ""}/admin/users?q=${TAG}`);
        await expect(rows(page).first()).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
        expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(scheme === "dark");
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "page overflow").toBeLessThanOrEqual(0);
        if (locale === "fa") {
          await expect(rows(page).first()).toContainText("هرگز وارد نشده");
          await expect(rows(page).first().locator("[dir=ltr]")).toHaveText(local(phones.sara!).replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]!));
        }
        if (size === "390") await expect(page.getByRole("columnheader").first()).toHaveText(locale === "fa" ? "نام" : "Name");
        const results = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
      });
    }
  }
}
