import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The admin Wallets list through the real server (admin-wallets spec): totals, columns, order,
// search by name and by phone (also for a user with no wallet), the Show filter and the URL, the
// states, permissions, and axe in both locales, both colour schemes and two screen sizes.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `e2ewal${Date.now()}`;
const PHONE_BASE = 9_150_000_000 + (Date.now() % 1_000_000) * 10;
let admin: AdminAccount;
let outsider: AdminAccount;
let pool: pg.Pool;
const userIds: string[] = [];
const intentIds: string[] = [];
const phones: Record<string, string> = {};

async function user(key: string, given: string | null, family: string | null, status = "active") {
  const phone = `+98${PHONE_BASE + userIds.length}`;
  const row = await pool.query("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name, status) VALUES ($1, now(), $2, $3, $4) RETURNING id", [phone, given, family, status]);
  userIds.push(row.rows[0].id as string);
  phones[key] = phone;
  return row.rows[0].id as string;
}
async function wallet(userId: string, posted: number, held: number, updatedAt: Date) {
  await pool.query("INSERT INTO wallet_accounts (user_id, posted_balance_toman, held_total_toman, updated_at) VALUES ($1,$2,$3,$4)", [userId, posted, held, updatedAt]);
}

test.beforeAll(async () => {
  admin = await createAdminAccount("+989125550261");
  outsider = await createAdminAccount("+989125550262", { permissions: ["view-orders"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const sara = await user("sara", `${TAG} Sara`, "Rad");
  const disabled = await user("disabled", `${TAG} Off`, "Line", "disabled");
  const empty = await user("empty", `${TAG} Empty`, null);
  const nameless = await user("nameless", null, null);
  await user("bare", `${TAG} Bare`, "Walletless"); // no wallet row
  await wallet(sara, 1_500_000, 200_000, new Date(Date.UTC(2026, 0, 9, 10)));
  await wallet(disabled, 300_000, 0, new Date(Date.UTC(2026, 0, 5, 10)));
  await wallet(empty, 0, 0, new Date(Date.UTC(2026, 0, 3, 10)));
  await wallet(nameless, 50_000, 50_000, new Date(Date.UTC(2026, 0, 1, 10)));
  // Sara has two waiting top-ups (open, deadline in the future).
  for (let i = 0; i < 2; i += 1) {
    const row = await pool.query("INSERT INTO payment_intents (kind, user_id, amount_toman, locale, status, deadline_at) VALUES ('wallet_topup', $1, 100000, 'fa', 'open', now() + interval '10 minutes') RETURNING id", [sara]);
    intentIds.push(row.rows[0].id as string);
  }
  // An open top-up past its deadline is not pending.
  intentIds.push((await pool.query("INSERT INTO payment_intents (kind, user_id, amount_toman, locale, status, deadline_at) VALUES ('wallet_topup', $1, 100000, 'fa', 'open', now() - interval '1 hour') RETURNING id", [empty])).rows[0].id as string);
});
test.afterAll(async () => {
  await pool?.query("DELETE FROM payment_intents WHERE id = ANY($1)", [intentIds]);
  await pool?.query("DELETE FROM wallet_accounts WHERE user_id = ANY($1)", [userIds]);
  await pool?.query("DELETE FROM users WHERE id = ANY($1)", [userIds]);
  await pool?.end();
  await admin?.cleanup();
  await outsider?.cleanup();
});

const rows = (page: Page) => page.locator("tbody tr");
const local = (e164: string) => `0${e164.slice(3, 6)} ${e164.slice(6, 9)} ${e164.slice(9)}`;

test("totals, columns and newest-activity-first order", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/wallets?q=${TAG}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Wallets");

  // The totals are shop-wide: independent of the search, and equal to the stored sums.
  const sums = (await pool.query("SELECT sum(posted_balance_toman)::text AS posted, sum(held_total_toman)::text AS held FROM wallet_accounts")).rows[0];
  const grouped = (value: string) => Number(value).toLocaleString("en-US");
  const figure = (key: string) => page.locator(`[data-slot="strip-figure"][data-figure="${key}"] [data-slot="strip-now-value"]`);
  await expect(figure("totalBalance")).toHaveText(`${grouped(sums.posted)} Toman`);
  await expect(figure("totalOnHold")).toHaveText(`${grouped(sums.held)} Toman`);

  // Four wallet owners match the tag (the walletless user is not listed by a name search).
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).nth(0)).toContainText(`${TAG} Sara Rad`);
  await expect(rows(page).nth(0)).toContainText("1,500,000 Toman");
  await expect(rows(page).nth(0)).toContainText("200,000 Toman");
  await expect(rows(page).nth(0)).toContainText("1,300,000 Toman"); // spendable
  await expect(rows(page).nth(0)).toContainText("2 pending");
  await expect(rows(page).nth(0).locator("[dir=ltr]")).toHaveText(local(phones.sara!));
  await expect(rows(page).nth(1)).toContainText(`${TAG} Off Line`);
  await expect(rows(page).nth(1)).toContainText("Disabled");
  await expect(rows(page).nth(1)).not.toContainText("pending");
  await expect(rows(page).nth(2)).toContainText(`${TAG} Empty`);
  await expect(rows(page).nth(2)).not.toContainText("pending"); // its open top-up is past its deadline
  await expect(page.getByRole("columnheader")).toHaveText(["Name", "Phone", "Balance", "On hold", "Spendable", "Pending", "Last activity"]);
});

test("a phone search finds a user without a wallet, as zeros with no activity", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/wallets");
  await page.getByRole("searchbox", { name: "Search wallets" }).fill(local(phones.bare!).replaceAll(" ", ""));
  await expect(page).toHaveURL(/q=/);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText(`${TAG} Bare Walletless`);
  await expect(rows(page).first()).toContainText("No wallet activity");
  await expect(rows(page).first()).toContainText("0 Toman");
  await expect(rows(page).first().getByRole("cell").last()).toHaveText("—");
  // Names are searched among wallet owners only.
  await page.getByRole("searchbox", { name: "Search wallets" }).fill(`${TAG} walletless`);
  await expect(page.getByText("No wallets match")).toBeVisible();
});

test("the Show filter and Clear filters round-trip through the URL; invalid values are dropped", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/wallets?q=${TAG}`);
  await page.getByRole("combobox", { name: "Show" }).click();
  await page.getByRole("option", { name: "With held funds" }).click();
  await expect(page).toHaveURL(/filter=held/);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText(`${TAG} Sara Rad`);

  await page.getByRole("combobox", { name: "Show" }).click();
  await page.getByRole("option", { name: "With pending payments" }).click();
  await expect(page).toHaveURL(/filter=pending/);
  await expect(rows(page)).toHaveCount(1);

  await page.getByRole("combobox", { name: "Show" }).click();
  await page.getByRole("option", { name: "With balance" }).click();
  await expect(page).toHaveURL(/filter=balance/);
  await expect(rows(page)).toHaveCount(2); // Sara and the disabled owner; the empty wallet has no balance
  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await expect(page).toHaveURL(/\/en\/admin\/wallets$/);

  await gotoHydrated(page, "/en/admin/wallets?filter=bogus&page=0");
  await expect(page.getByRole("combobox", { name: "Show" })).toContainText("All wallets");
  await gotoHydrated(page, "/en/admin/wallets?page=999");
  // Past the end: the client moves to the last page (page 1 here, so the parameter goes away).
  await expect(page).not.toHaveURL(/page=999/);
  await expect(rows(page).first()).toBeVisible();
});

test("a row opens the wallet detail by user id", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/wallets?q=${TAG}`);
  const sara = (await pool.query("SELECT id FROM users WHERE phone_e164 = $1", [phones.sara])).rows[0].id as string;
  await expect(page.getByRole("link", { name: `${TAG} Sara Rad` })).toHaveAttribute("href", `/en/admin/wallets/${sara}?q=${TAG}`);
  await rows(page).first().getByRole("cell").nth(2).click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/wallets/${sara}\\?q=${TAG}$`));
});

test("the states: loading, none yet, no results and the load error with Retry", async ({ page }) => {
  await admin.signIn(page);
  const empty = { items: [], total: 0, page: 1, pageSize: 20, totals: { postedToman: 0, heldToman: 0 } };
  await page.route(/\/api\/v1\/admin\/wallets\?.*|\/api\/v1\/admin\/wallets$/, (route) => route.fulfill({ json: empty }));
  await gotoHydrated(page, "/en/admin/wallets");
  await expect(page.getByText("No wallets yet")).toBeVisible();
  await gotoHydrated(page, "/en/admin/wallets?q=zzz");
  await expect(page.getByText("No wallets match")).toBeVisible();
  await page.unrouteAll();

  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/api\/v1\/admin\/wallets(\?.*)?$/, async (route) => {
    await gate;
    await route.continue();
  });
  await gotoHydrated(page, "/en/admin/wallets");
  await expect(page.locator('[data-slot="list-loading"]')).toBeVisible();
  release();
  await expect(rows(page).first()).toBeVisible();
  await page.unrouteAll();

  let fail = true;
  await page.route(/\/api\/v1\/admin\/wallets(\?.*)?$/, (route) => (fail ? route.fulfill({ status: 500, json: { statusCode: 500, data: { code: "internal_error" } } }) : route.continue()));
  await gotoHydrated(page, "/en/admin/wallets");
  await expect(page.getByRole("alert").filter({ hasText: "Wallets could not be loaded." })).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(rows(page).first()).toBeVisible();
});

test("the page answers the admin 404 without view-wallets, and the API refuses the same admin", async ({ page, request }) => {
  expect((await request.get("/api/v1/admin/wallets")).status()).toBe(401);
  await outsider.signIn(page);
  expect((await page.goto("/en/admin/wallets"))?.status()).toBe(404);
  expect(await page.evaluate(async () => (await fetch("/api/v1/admin/wallets")).status)).toBe(403);
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the list passes axe, in the right direction; the table scrolls inside itself`, async ({ page }) => {
        test.setTimeout(90_000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await admin.signIn(page);
        await gotoHydrated(page, `${locale === "en" ? "/en" : ""}/admin/wallets?q=${TAG}`);
        await expect(rows(page).first()).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
        expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(scheme === "dark");
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "page overflow").toBeLessThanOrEqual(0);
        if (locale === "fa") await expect(rows(page).first()).toContainText("۲ در انتظار");
        if (size === "390") {
          // The strip with the totals folds into "Insights" on a phone, and Name is the first column.
          await expect(page.locator('[data-slot="analytics-strip-toggle"]')).toBeVisible();
          await expect(page.locator('[data-slot="analytics-strip-body"]')).toBeHidden();
          await expect(page.getByRole("columnheader").first()).toHaveText(locale === "fa" ? "نام" : "Name");
        }
        const results = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
      });
    }
  }
}
