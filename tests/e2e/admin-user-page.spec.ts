import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The admin user page through the real server (admin-users spec "User page"): header badges, the
// Account and Access cards, the wallet and reviews links, every account action in its dialog, the
// actions hidden when the rules forbid them, the already-changed message, the session-ended dialog
// after a demotion, and axe in both locales, both colour schemes and two screen sizes.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `e2eusp${Date.now()}`;
const PHONE_BASE = 9_170_000_000 + (Date.now() % 1_000_000) * 10;
const MANAGER_KEYS = ["view-users", "create-users", "edit-users", "disable-users", "promote-admins", "demote-admins", "manage-roles", "view-wallets", "moderate-reviews"];
let superActor: AdminAccount;
let manager: AdminAccount;
let viewer: AdminAccount;
let victim: AdminAccount;
let creator: AdminAccount;
let pool: pg.Pool;
const userIds: string[] = [];
const roleIds: string[] = [];
const phones: Record<string, string> = {};
const ids: Record<string, string> = {};
let ownDefaultAdminId: string | null = null;
let superRoleId = "";
let alphaRole = "";

async function user(key: string, given: string | null, family: string | null, options: { status?: string } = {}) {
  const phone = `+98${PHONE_BASE + userIds.length}`;
  const row = await pool.query("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name, status) VALUES ($1, now(), $2, $3, $4) RETURNING id", [
    phone,
    given,
    family,
    options.status ?? "active",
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
const grant = (userId: string, roleId: string) => pool.query("INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [userId, roleId]);

test.beforeAll(async () => {
  superActor = await createAdminAccount("+989125550301");
  manager = await createAdminAccount("+989125550302", { permissions: MANAGER_KEYS });
  viewer = await createAdminAccount("+989125550303", { permissions: ["view-users"] });
  victim = await createAdminAccount("+989125550304", { permissions: ["view-users"] });
  creator = await createAdminAccount("+989125550305", { permissions: ["view-users", "create-users"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  alphaRole = await role("Alpha");
  await role("Beta");
  superRoleId = (await pool.query("SELECT id FROM roles WHERE is_super")).rows[0].id as string;

  await user("sara", `${TAG} Sara`, "Rad");
  await user("nameless", null, null);
  await user("offShopper", `${TAG} Off`, "Shopper", { status: "disabled" });
  const mina = await user("mina", `${TAG} Mina`, "Admin");
  await user("bossAdmin", `${TAG} Boss`, "Super");
  await grant(mina, alphaRole);
  await grant(ids.bossAdmin!, superRoleId);
  // Mina has two live sessions and has never been listed as signed out.
  for (const n of [1, 2]) {
    await pool.query(
      "INSERT INTO auth_sessions (user_id, token_hash, created_at, last_seen_at, idle_expires_at, absolute_expires_at) VALUES ($1, $2, now(), now(), now() + interval '1 day', now() + interval '2 days')",
      [mina, `${TAG}${n}`.padEnd(64, "0").slice(0, 64)],
    );
  }
  const existing = await pool.query("SELECT id, phone_e164 FROM users WHERE is_default_admin");
  if (existing.rows[0]) {
    ids.default = existing.rows[0].id as string;
    phones.default = existing.rows[0].phone_e164 as string;
  } else {
    ownDefaultAdminId = await user("default", `${TAG} Owner`, "One");
    await pool.query("UPDATE users SET is_default_admin = true WHERE id = $1", [ownDefaultAdminId]);
    await grant(ownDefaultAdminId, superRoleId);
  }
});
test.afterAll(async () => {
  // Accounts the tests created through the dialog carry the tag too. The default admin is never touched.
  const tagged = (await pool.query("SELECT id FROM users WHERE given_name LIKE $1 AND NOT is_default_admin", [`${TAG}%`])).rows.map((row) => row.id as string);
  const everyone = [...new Set([...userIds.filter((id) => id !== ids.default), ...tagged])];
  await pool?.query("DELETE FROM auth_sessions WHERE user_id = ANY($1)", [everyone]);
  await pool?.query("DELETE FROM user_roles WHERE user_id = ANY($1)", [everyone]);
  await pool?.query("DELETE FROM roles WHERE id = ANY($1)", [roleIds]);
  // Accounts named in audit events stay (append-only); they hold nothing.
  for (const id of everyone) await pool?.query("DELETE FROM users WHERE id = $1", [id]).catch(() => undefined);
  await pool?.end();
  for (const account of [superActor, manager, viewer, victim, creator]) await account?.cleanup();
});

const local = (e164: string) => `0${e164.slice(3, 6)} ${e164.slice(6, 9)} ${e164.slice(9)}`;
const open = async (page: Page, key: string, locale: "en" | "fa" = "en") => gotoHydrated(page, `${locale === "en" ? "/en" : ""}/admin/users/${ids[key]}`);
const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog");
const reasonBox = (page: Page) => dialog(page).getByLabel(/^Reason/);
const accountState = async (key: string) => (await pool.query("SELECT status FROM users WHERE id = $1", [ids[key]])).rows[0].status as string;
const roleCount = async (key: string) => Number((await pool.query("SELECT count(*) FROM user_roles WHERE user_id = $1", [ids[key]])).rows[0].count);

test("header badges, the Account and Access cards, and the wallet and reviews links", async ({ page }) => {
  test.setTimeout(90_000);
  await superActor.signIn(page);
  await open(page, "mina");
  await expect(heading(page)).toHaveText(`${TAG} Mina Admin`);
  const badges = page.locator('[data-slot="user-badges"]');
  await expect(badges).toContainText(local(phones.mina!));
  await expect(badges).toContainText("Admin");
  await expect(badges).not.toContainText("Disabled");
  const account = page.locator('[data-slot="account-card"]');
  await expect(account.locator('[data-slot="given-name"]')).toHaveText(`${TAG} Mina`);
  await expect(account.locator('[data-slot="family-name"]')).toHaveText("Admin");
  await expect(account.locator('[data-slot="active-sessions"]')).toHaveText("2");
  await expect(account).toContainText("Joined");
  const access = page.locator('[data-slot="access-card"]');
  await expect(access.locator('[data-slot="roles"]')).toContainText(`${TAG} Alpha`);
  await expect(page.locator('[data-slot="user-links"]').getByRole("link", { name: "Wallet" })).toHaveAttribute("href", `/en/admin/wallets/${ids.mina}`);
  await expect(page.getByRole("link", { name: "Reviews by this user" })).toHaveAttribute("href", `/en/admin/reviews?q=0${phones.mina!.slice(3)}`);

  await open(page, "nameless");
  await expect(heading(page)).toHaveText("No name");
  await expect(page.locator('[data-slot="no-roles"]')).toBeVisible();
  await expect(page.locator('[data-slot="user-badges"]')).toContainText("Shopper");
  await open(page, "offShopper");
  await expect(page.locator('[data-slot="user-badges"]')).toContainText("Disabled");
});

test("the default admin and one's own account are badged; an unknown id says not found", async ({ page }) => {
  await superActor.signIn(page);
  await open(page, "default");
  await expect(page.locator('[data-slot="user-badges"]')).toContainText("Default admin");
  const own = (await pool.query("SELECT id FROM users WHERE phone_e164 = $1", [superActor.phone])).rows[0].id as string;
  await gotoHydrated(page, `/en/admin/users/${own}`);
  await expect(page.locator('[data-slot="user-badges"]')).toContainText("You");
  await gotoHydrated(page, "/en/admin/users/00000000-0000-4000-8000-000000000000");
  await expect(page.locator('[data-slot="user-not-found"]')).toContainText("User not found");
  await page.getByRole("link", { name: "Back to users" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/users$/);
});

test("permissions: the page is the admin 404 without view-users; links and actions follow the keys", async ({ page }) => {
  await viewer.signIn(page);
  await open(page, "sara");
  await expect(heading(page)).toContainText("Sara Rad");
  await expect(page.locator('[data-slot="user-links"]')).toHaveCount(0);
  for (const name of ["Edit names", "Disable account", "Make admin"]) await expect(button(page, name)).toHaveCount(0);

  const outsider = await createAdminAccount("+989125550306", { permissions: ["view-orders"] });
  try {
    await outsider.signIn(page);
    expect((await page.goto(`/en/admin/users/${ids.sara}`))?.status()).toBe(404);
  } finally {
    await outsider.cleanup();
  }
});

test("actions the rules forbid are not offered: own account, a super account without a super actor, the default admin", async ({ page }) => {
  test.setTimeout(90_000);
  await manager.signIn(page);
  await open(page, "bossAdmin");
  await expect(button(page, "Edit names")).toBeVisible();
  for (const name of ["Disable account", "Edit roles", "Remove admin access", "Make admin"]) await expect(button(page, name)).toHaveCount(0);

  await open(page, "sara");
  for (const name of ["Edit names", "Disable account", "Make admin"]) await expect(button(page, name)).toBeVisible();
  await expect(button(page, "Edit roles")).toHaveCount(0);
  await expect(button(page, "Remove admin access")).toHaveCount(0);
  await open(page, "mina");
  for (const name of ["Disable account", "Edit roles", "Remove admin access"]) await expect(button(page, name)).toBeVisible();
  await expect(button(page, "Make admin")).toHaveCount(0);
  await open(page, "offShopper");
  await expect(button(page, "Enable account")).toBeVisible();
  await expect(button(page, "Disable account")).toHaveCount(0);
  await expect(button(page, "Make admin")).toHaveCount(0); // a disabled account can't be promoted

  // Own account: names only.
  const own = (await pool.query("SELECT id FROM users WHERE phone_e164 = $1", [manager.phone])).rows[0].id as string;
  await gotoHydrated(page, `/en/admin/users/${own}`);
  await expect(button(page, "Edit names")).toBeVisible();
  for (const name of ["Disable account", "Edit roles", "Remove admin access", "Make admin"]) await expect(button(page, name)).toHaveCount(0);

  // The default admin can't be disabled or demoted, but a super actor may still edit its roles.
  await superActor.signIn(page);
  await open(page, "default");
  await expect(button(page, "Edit names")).toBeVisible();
  await expect(button(page, "Disable account")).toHaveCount(0);
  await expect(button(page, "Remove admin access")).toHaveCount(0);
  await expect(button(page, "Edit roles")).toBeVisible();
  await button(page, "Edit roles").click();
  await expect(dialog(page).getByRole("switch", { name: "Super admin" })).toBeChecked();
  await expect(dialog(page).getByRole("switch", { name: "Super admin" })).toBeDisabled();
});

test("Edit names validates, saves with a toast, and the page shows the new names", async ({ page }) => {
  await manager.signIn(page);
  await open(page, "sara");
  await button(page, "Edit names").click();
  await expect(dialog(page).getByLabel("Given name")).toHaveValue(`${TAG} Sara`);
  await dialog(page).getByLabel("Given name").fill("");
  await dialog(page).getByRole("button", { name: "Save names" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("This field is required.");
  await dialog(page).getByLabel("Given name").fill(`${TAG} Sarah`);
  await dialog(page).getByRole("button", { name: "Save names" }).click();
  await expect(page.getByText("Names saved")).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  await expect(heading(page)).toHaveText(`${TAG} Sarah Rad`);
  await expect(button(page, "Edit names")).toBeFocused();
});

test("Disable and Enable need a reason, show a toast and refetch", async ({ page }) => {
  await manager.signIn(page);
  await open(page, "sara");
  await button(page, "Disable account").click();
  await expect(dialog(page)).toContainText("Disable");
  await dialog(page).getByRole("button", { name: "Disable account" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("at least 3 characters");
  expect(await accountState("sara")).toBe("active");
  await reasonBox(page).fill("Chargeback dispute");
  await dialog(page).getByRole("button", { name: "Disable account" }).click();
  await expect(page.getByText("Account disabled")).toBeVisible();
  await expect(page.locator('[data-slot="user-badges"]')).toContainText("Disabled");
  await expect(button(page, "Enable account")).toBeVisible();
  expect(await accountState("sara")).toBe("disabled");

  await button(page, "Enable account").click();
  await reasonBox(page).fill("Resolved with the bank");
  await dialog(page).getByRole("button", { name: "Enable account" }).click();
  await expect(page.getByText("Account enabled")).toBeVisible();
  await expect(page.locator('[data-slot="user-badges"]')).not.toContainText("Disabled");
  expect(await accountState("sara")).toBe("active");
});

test("Make admin, Edit roles (last role points to Remove admin access) and Remove admin access", async ({ page }) => {
  await manager.signIn(page);
  await open(page, "nameless");
  await button(page, "Make admin").click();
  // A non-super actor is never offered Super admin.
  await expect(dialog(page).getByRole("switch", { name: `${TAG} Alpha` })).toBeVisible();
  await expect(dialog(page).getByRole("switch", { name: "Super admin" })).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Make admin" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("Choose at least one role.");
  await dialog(page).getByRole("switch", { name: `${TAG} Alpha` }).click();
  await dialog(page).getByRole("button", { name: "Make admin" }).click();
  await expect(page.getByText("Admin access granted")).toBeVisible();
  await expect(page.locator('[data-slot="roles"]')).toContainText(`${TAG} Alpha`);
  await expect(page.locator('[data-slot="user-badges"]')).toContainText("Admin");

  await button(page, "Edit roles").click();
  await dialog(page).getByRole("switch", { name: `${TAG} Beta` }).click();
  await dialog(page).getByRole("button", { name: "Save roles" }).click();
  await expect(page.getByText("Roles saved")).toBeVisible();
  await expect(page.locator('[data-slot="roles"]')).toContainText(`${TAG} Beta`);
  expect(await roleCount("nameless")).toBe(2);

  // Removing every role is not a role edit: the dialog says so and leads to Remove admin access.
  await button(page, "Edit roles").click();
  await dialog(page).getByRole("switch", { name: `${TAG} Alpha` }).click();
  await dialog(page).getByRole("switch", { name: `${TAG} Beta` }).click();
  await dialog(page).getByRole("button", { name: "Save roles" }).click();
  await expect(dialog(page).locator('[data-slot="roles-problem"]')).toContainText("Remove admin access");
  expect(await roleCount("nameless")).toBe(2);
  await dialog(page).locator('[data-slot="roles-to-demote"]').click();
  await expect(dialog(page)).toContainText("Remove admin access from");
  await dialog(page).getByRole("button", { name: "Remove admin access" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("at least 3 characters");
  await reasonBox(page).fill("Left the team");
  await dialog(page).getByRole("button", { name: "Remove admin access" }).click();
  await expect(page.getByText("Admin access removed")).toBeVisible();
  await expect(page.locator('[data-slot="no-roles"]')).toBeVisible();
  expect(await roleCount("nameless")).toBe(0);
});

test("a super actor can give Super admin; a changed account answers \"already changed\" and refetches", async ({ page }) => {
  await superActor.signIn(page);
  await open(page, "mina");
  await button(page, "Edit roles").click();
  await expect(dialog(page).getByRole("switch", { name: "Super admin" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Another admin disables the account while the Disable dialog is open.
  await open(page, "mina");
  await button(page, "Disable account").click();
  await pool.query("UPDATE users SET status = 'disabled' WHERE id = $1", [ids.mina]);
  await reasonBox(page).fill("Policy breach");
  await dialog(page).getByRole("button", { name: "Disable account" }).click();
  await expect(page.getByText("This account was already changed. It was reloaded.")).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator('[data-slot="user-badges"]')).toContainText("Disabled");
  await pool.query("UPDATE users SET status = 'active' WHERE id = $1", [ids.mina]);
});

/** Opens the list and, once its rows have loaded (the header is then final), the New user dialog. */
async function openNewUser(page: Page) {
  await gotoHydrated(page, "/en/admin/users");
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await button(page, "New user").click();
  await expect(dialog(page)).toBeVisible();
}

test("New user: a shopper, an existing phone with \"Open that account\", and Make admin only for the three keys", async ({ page }) => {
  test.setTimeout(90_000);
  await creator.signIn(page);
  await openNewUser(page);
  await expect(dialog(page).getByRole("switch", { name: "Make admin" })).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Create user" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("Enter a phone number.");
  await dialog(page).getByLabel("Phone").fill("12345");
  await dialog(page).getByRole("button", { name: "Create user" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("Iranian mobile");
  await dialog(page).getByLabel("Phone").fill(phones.sara!.replace("+98", "0"));
  await dialog(page).getByRole("button", { name: "Create user" }).click();
  const inUse = dialog(page).locator('[data-slot="phone-in-use"]');
  await expect(inUse).toContainText("already exists");
  await inUse.getByRole("link", { name: "Open that account" }).click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/users/${ids.sara}$`));

  await openNewUser(page);
  await dialog(page).getByLabel("Phone").fill(`0${PHONE_BASE + 500}`);
  await dialog(page).getByLabel("Given name").fill(`${TAG} Neo`);
  await dialog(page).getByRole("button", { name: "Create user" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("This field is required.");
  await dialog(page).getByLabel("Family name").fill("Shopper");
  await dialog(page).getByRole("button", { name: "Create user" }).click();
  await expect(page.getByText("User created")).toBeVisible();
  await expect(page).toHaveURL(/\/en\/admin\/users\/[0-9a-f-]{36}$/);
  await expect(heading(page)).toHaveText(`${TAG} Neo Shopper`);
  await expect(page.locator('[data-slot="user-badges"]')).toContainText("Shopper");
  await expect(page.locator('[data-slot="account-card"]')).toContainText("Never signed in");

  // The three keys together unlock Make admin; Super admin is for a super actor only.
  await manager.signIn(page);
  await openNewUser(page);
  await dialog(page).getByRole("switch", { name: "Make admin" }).click();
  await expect(dialog(page).getByRole("switch", { name: `${TAG} Alpha` })).toBeVisible();
  await expect(dialog(page).getByRole("switch", { name: "Super admin" })).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Create user" }).click();
  await expect(dialog(page).getByRole("alert").filter({ hasText: "Choose at least one role." })).toBeVisible();
  await page.keyboard.press("Escape");

  await superActor.signIn(page);
  await openNewUser(page);
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByRole("switch", { name: "Make admin" }).click();
  await expect(dialog(page).getByRole("switch", { name: "Super admin" })).toBeVisible();
});

test("a demoted admin with the panel open sees the session-ended dialog on their next action", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await victim.signIn(page);
  await gotoHydrated(page, "/en/admin/users");
  await expect(page.locator("tbody tr").first()).toBeVisible();

  const other = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.250.7" } });
  try {
    const otherPage = await other.newPage();
    await superActor.signIn(otherPage);
    const victimId = (await pool.query("SELECT id FROM users WHERE phone_e164 = $1", [victim.phone])).rows[0].id as string;
    const status = await otherPage.evaluate(async (id) => {
      const response = await fetch(`/api/v1/admin/users/${id}/demote`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: "End of contract" }) });
      return response.status;
    }, victimId);
    expect(status).toBe(200);
  } finally {
    await other.close();
  }

  await page.getByRole("searchbox", { name: "Search users" }).fill(`${TAG} mina`);
  const ended = page.getByRole("alertdialog", { name: "Session ended" });
  await expect(ended).toBeVisible();
  await expect(ended.getByRole("button", { name: "Go to the shop" })).toBeVisible();
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the user page and its dialog pass axe, in the right direction`, async ({ page }) => {
        test.setTimeout(90_000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await superActor.signIn(page);
        await open(page, "mina", locale);
        await expect(page.locator('[data-slot="access-card"]')).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
        expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(scheme === "dark");
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "page overflow").toBeLessThanOrEqual(0);
        if (locale === "fa") {
          await expect(page.locator('[data-slot="active-sessions"]')).toHaveText("۲");
          await expect(page.locator('[data-slot="user-badges"] [dir=ltr]')).toHaveText(local(phones.mina!).replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]!));
        }
        const scan = async () => (await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
        expect(await scan()).toEqual([]);

        await page.locator('[data-slot="edit-roles"]').click();
        await expect(dialog(page).getByRole("switch").first()).toBeVisible();
        expect(await scan()).toEqual([]);
        await page.keyboard.press("Escape");
        await page.locator('[data-slot="remove-access"]').click();
        await expect(dialog(page).getByRole("textbox")).toBeVisible();
        expect(await scan()).toEqual([]);
      });
    }
  }
}
