import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The wallet adjustment dialog through the real server (admin-wallets spec "Wallet adjustment"):
// who sees the button, both steps and Back, validation, the server's insufficient-funds answer, the
// in-flight state, a fresh request id per opening, the success refresh, and axe in both locales,
// both colour schemes and two screen sizes. The money tables are append-only for the app role, so
// the fixtures are written and removed through the superuser connection (DATABASE_ADMIN_URL).
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `e2eadj${Date.now()}`;
const ADMIN_PHONE = "+989125550291";
let adjuster: AdminAccount;
let viewer: AdminAccount;
let pool: pg.Pool;
let adminUserId = "";
const userIds: string[] = [];
let target: { id: string; accountId: string; phone: string };

const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];
const local = (e164: string) => `0${e164.slice(3, 6)} ${e164.slice(6, 9)} ${e164.slice(9)}`;

test.beforeAll(async () => {
  if (!process.env.DATABASE_ADMIN_URL) throw new Error("DATABASE_ADMIN_URL is needed to write ledger fixtures");
  adjuster = await createAdminAccount(ADMIN_PHONE, { permissions: ["view-wallets", "view-wallet-transactions", "adjust-wallets"] });
  viewer = await createAdminAccount("+989125550292", { permissions: ["view-wallets", "view-wallet-transactions"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_ADMIN_URL.replace(/\/[^/]*$/, `/${new URL(process.env.DATABASE_URL!).pathname.slice(1)}`) });
  adminUserId = String((await q("SELECT id FROM users WHERE phone_e164 = $1", [ADMIN_PHONE]))[0]!.id);
  await q("UPDATE users SET given_name = 'Sara', family_name = 'Admin' WHERE id = $1", [adminUserId]);
  const f = createWalletFactory(q);
  const id = await f.user();
  userIds.push(id);
  await q("UPDATE users SET given_name = $2, family_name = 'Customer' WHERE id = $1", [id, `${TAG}Nia`]);
  const accountId = await f.account({ userId: id });
  await f.post({ accountId, type: "topup_credit", amountToman: 100_000 });
  await f.hold({ accountId, amountToman: 30_000 });
  target = { id, accountId, phone: String((await q("SELECT phone_e164 FROM users WHERE id = $1", [id]))[0]!.phone_e164) };
});
test.afterAll(async () => {
  const accounts = "SELECT id FROM wallet_accounts WHERE user_id = ANY($1)";
  const orders = "SELECT id FROM orders WHERE user_id = ANY($1)";
  const removals: [string, string][] = [
    ["wallet_holds", `wallet_account_id IN (${accounts})`],
    ["wallet_ledger_entries", `wallet_account_id IN (${accounts})`],
    ["payment_attempts", "intent_id IN (SELECT id FROM payment_intents WHERE user_id = ANY($1))"],
    ["payment_intents", "user_id = ANY($1)"],
    ["wallet_accounts", "user_id = ANY($1)"],
    ["order_state_history", `order_id IN (${orders})`],
    ["order_items", `order_id IN (${orders})`],
    ["orders", "user_id = ANY($1)"],
  ];
  for (const [table, where] of removals) {
    await q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
    await q(`DELETE FROM ${table} WHERE ${where}`, [userIds]);
    await q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
  }
  // The ledger entries the adjustments wrote reference the admin as actor; they went with the wallet above.
  await q("DELETE FROM users WHERE id = ANY($1)", [userIds]).catch(() => undefined);
  await pool?.end();
  await adjuster?.cleanup();
  await viewer?.cleanup();
});

const dialog = (page: Page) => page.locator('[data-slot="wallet-adjust-dialog"]');
const openDialog = async (page: Page, locale = "en") => {
  await gotoHydrated(page, `${locale === "en" ? "/en" : ""}/admin/wallets/${target.id}`);
  await expect(page.locator('[data-slot="stat-balance"]')).toBeVisible();
  await page.locator('[data-slot="adjust-balance-button"]').click();
  await expect(dialog(page)).toBeVisible();
};
const fill = async (page: Page, amount: string, reason: string, direction?: "Add to wallet" | "Deduct from wallet") => {
  if (direction) await dialog(page).getByLabel(direction).check();
  await dialog(page).getByLabel("Amount").fill(amount);
  await dialog(page).getByLabel("Reason").fill(reason);
};
const balanceNow = async () => Number((await q("SELECT posted_balance_toman FROM wallet_accounts WHERE id = $1", [target.accountId]))[0]!.posted_balance_toman);
const adjustmentCount = async () => Number((await q("SELECT count(*)::int AS n FROM wallet_ledger_entries WHERE wallet_account_id = $1 AND type = 'adjustment'", [target.accountId]))[0]!.n);

test("the button needs adjust-wallets and is never offered on the admin's own wallet", async ({ page }) => {
  await adjuster.signIn(page);
  await gotoHydrated(page, `/en/admin/wallets/${target.id}`);
  await expect(page.locator('[data-slot="stat-balance"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Adjust balance" })).toBeVisible();
  await gotoHydrated(page, `/en/admin/wallets/${adminUserId}`);
  await expect(page.locator('[data-slot="stat-balance"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Adjust balance" })).toHaveCount(0);
  // A direct request on the own wallet is refused by the server.
  const status = await page.evaluate(async (id) => (await fetch(`/api/v1/admin/wallets/${id}/adjustments`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ direction: "credit", amountToman: 1000, reason: "Own wallet", requestId: crypto.randomUUID() }) })).status, adminUserId);
  expect(status).toBe(403);

  await viewer.signIn(page);
  await gotoHydrated(page, `/en/admin/wallets/${target.id}`);
  await expect(page.locator('[data-slot="stat-balance"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Adjust balance" })).toHaveCount(0);
});

test("step one validates inline; step two shows the result and Back keeps the input", async ({ page }) => {
  await adjuster.signIn(page);
  await openDialog(page);
  await expect(dialog(page).getByText("The customer sees this reason in their wallet history")).toBeVisible();
  await expect(dialog(page).getByLabel("Add to wallet")).toBeChecked();

  await dialog(page).getByRole("button", { name: "Review" }).click();
  await expect(dialog(page).getByRole("alert").filter({ hasText: "Enter an amount from 1 to 100,000,000 Toman" })).toBeVisible();
  await expect(dialog(page).getByRole("alert").filter({ hasText: "Write a reason of at least 5 characters" })).toBeVisible();

  await fill(page, "100000001", "abcd");
  await dialog(page).getByRole("button", { name: "Review" }).click();
  await expect(dialog(page).getByRole("alert").filter({ hasText: "Enter an amount from 1 to 100,000,000 Toman" })).toBeVisible();
  await expect(dialog(page).getByRole("alert").filter({ hasText: "at least 5 characters" })).toBeVisible();

  // A deduction beyond Spendable (70,000) is refused before anything is sent.
  await fill(page, "70001", "Duplicate refund", "Deduct from wallet");
  await dialog(page).getByRole("button", { name: "Review" }).click();
  await expect(dialog(page).getByRole("alert")).toHaveText("Only 70,000 Toman can be deducted");

  await fill(page, "50000", "  Courier delay goodwill  ", "Add to wallet");
  await expect(dialog(page).getByLabel("Amount")).toHaveValue("50,000");
  await expect(dialog(page).locator('[data-slot="reason-counter"]')).toHaveText(/^\d+ \/ 200$/);
  await dialog(page).getByRole("button", { name: "Review" }).click();

  const confirmStep = dialog(page).locator('[data-step="confirm"]');
  await expect(confirmStep.locator('[data-slot="adjust-summary"]')).toHaveText(`Add 50,000 Toman to ${TAG}Nia Customer (${local(target.phone)}).`);
  await expect(confirmStep.locator('[data-slot="adjust-balance"]')).toHaveText("100,000 Toman → 150,000 Toman");
  await expect(confirmStep.locator('[data-slot="adjust-spendable"]')).toHaveText("70,000 Toman → 120,000 Toman");
  await expect(confirmStep.locator('[data-slot="adjust-reason"]')).toHaveText("Courier delay goodwill");
  expect(await adjustmentCount()).toBe(0); // nothing is saved before Confirm

  await dialog(page).getByRole("button", { name: "Back" }).click();
  await expect(dialog(page).getByLabel("Amount")).toHaveValue("50,000");
  await expect(dialog(page).getByLabel("Reason")).toHaveValue("  Courier delay goodwill  ");
  await expect(dialog(page).getByLabel("Add to wallet")).toBeChecked();
  expect(await adjustmentCount()).toBe(0);
});

test("a deduction shows its result as a decrease", async ({ page }) => {
  await adjuster.signIn(page);
  await openDialog(page);
  await fill(page, "20000", "Duplicate refund", "Deduct from wallet");
  await dialog(page).getByRole("button", { name: "Review" }).click();
  const confirmStep = dialog(page).locator('[data-step="confirm"]');
  await expect(confirmStep.locator('[data-slot="adjust-summary"]')).toContainText(`Deduct 20,000 Toman from ${TAG}Nia Customer`);
  await expect(confirmStep.locator('[data-slot="adjust-balance"]')).toHaveText("100,000 Toman → 80,000 Toman");
  await expect(confirmStep.locator('[data-slot="adjust-spendable"]')).toHaveText("70,000 Toman → 50,000 Toman");
});

test("a failed request keeps the input and a retry reuses the request id; each opening gets a new one", async ({ page }) => {
  await adjuster.signIn(page);
  await openDialog(page);
  const ids: string[] = [];
  await page.route(/\/api\/v1\/admin\/wallets\/[^/]+\/adjustments$/, async (route) => {
    ids.push(JSON.parse(route.request().postData() ?? "{}").requestId);
    await route.fulfill({ status: 500, json: { statusCode: 500, data: { code: "internal_error" } } });
  });
  await fill(page, "5000", "Goodwill gesture");
  await dialog(page).getByRole("button", { name: "Review" }).click();
  await dialog(page).getByRole("button", { name: "Confirm" }).click();
  await expect(page.locator("[data-sonner-toast]").first()).toContainText("could not be adjusted");
  await expect(dialog(page).locator('[data-step="confirm"]')).toBeVisible();
  await expect(dialog(page).getByRole("button", { name: "Confirm" })).toBeEnabled();
  await dialog(page).getByRole("button", { name: "Confirm" }).click();
  await expect.poll(() => ids.length).toBe(2);
  expect(ids[0]).toBe(ids[1]); // a retry of the same dialog is the same request
  await dialog(page).getByRole("button", { name: "Back" }).click();
  await expect(dialog(page).getByLabel("Amount")).toHaveValue("5,000");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);

  await page.locator('[data-slot="adjust-balance-button"]').click();
  await expect(dialog(page).getByLabel("Amount")).toHaveValue(""); // a reopened dialog starts empty
  await fill(page, "5000", "Goodwill gesture");
  await dialog(page).getByRole("button", { name: "Review" }).click();
  await dialog(page).getByRole("button", { name: "Confirm" }).click();
  await expect.poll(() => ids.length).toBe(3);
  expect(ids[2]).not.toBe(ids[0]);
  expect(await adjustmentCount()).toBe(0);
});

test("Confirm is disabled with a spinner while in flight and the dialog cannot be dismissed", async ({ page }) => {
  await adjuster.signIn(page);
  await openDialog(page);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/api\/v1\/admin\/wallets\/[^/]+\/adjustments$/, async (route) => {
    await gate;
    await route.fulfill({ status: 500, json: { statusCode: 500, data: { code: "internal_error" } } });
  });
  await fill(page, "5000", "Goodwill gesture");
  await dialog(page).getByRole("button", { name: "Review" }).click();
  await dialog(page).getByRole("button", { name: "Confirm" }).click();
  // While loading the label is kept in layout but hidden, so the busy button is found by its state.
  const busy = dialog(page).locator('button[aria-busy="true"]');
  await expect(busy).toBeDisabled();
  await expect(busy.locator('[data-slot="button-spinner"]')).toBeVisible();
  await expect(busy.locator('[data-slot="button-label"]')).toHaveText("Confirm");
  await expect(dialog(page).getByRole("button", { name: "Back" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeVisible();
  release();
  await expect(dialog(page).getByRole("button", { name: "Confirm" })).toBeEnabled();
});

test("when Spendable shrank meanwhile, the server's 422 returns to step one with the figure and the input", async ({ page }) => {
  await adjuster.signIn(page);
  await openDialog(page);
  await fill(page, "60000", "Duplicate refund", "Deduct from wallet");
  await dialog(page).getByRole("button", { name: "Review" }).click();
  await expect(dialog(page).locator('[data-step="confirm"]')).toBeVisible();
  // Another order grabs 50,000 of the funds after the page loaded: Spendable is now 20,000.
  await q("UPDATE wallet_accounts SET held_total_toman = 80000 WHERE id = $1", [target.accountId]);
  await dialog(page).getByRole("button", { name: "Confirm" }).click();
  await expect(dialog(page).locator('[data-step="edit"]')).toBeVisible();
  await expect(dialog(page).getByRole("alert")).toHaveText("Only 20,000 Toman can be deducted");
  await expect(dialog(page).getByLabel("Amount")).toHaveValue("60,000");
  await expect(dialog(page).getByLabel("Reason")).toHaveValue("Duplicate refund");
  expect(await adjustmentCount()).toBe(0);
  expect(await balanceNow()).toBe(100_000);
  await q("UPDATE wallet_accounts SET held_total_toman = 30000 WHERE id = $1", [target.accountId]);
});

test("a confirmed credit posts once: toast, dialog closes, balances and history refresh", async ({ page }) => {
  await adjuster.signIn(page);
  await openDialog(page);
  await fill(page, "50000", "Courier delay goodwill");
  await dialog(page).getByRole("button", { name: "Review" }).click();
  await dialog(page).getByRole("button", { name: "Confirm" }).click();
  await expect(page.locator("[data-sonner-toast]").first()).toContainText("Balance adjusted");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator('[data-slot="stat-balance"]')).toHaveText("150,000 Toman");
  await expect(page.locator('[data-slot="stat-spendable"]')).toHaveText("120,000 Toman");
  const first = page.locator('[data-slot="wallet-history"] tbody tr').first();
  await expect(first).toContainText("Shop adjustment");
  await expect(first).toContainText("+50,000");
  await expect(first).toContainText("Courier delay goodwill · by Sara Admin");
  expect(await adjustmentCount()).toBe(1);
  expect(await balanceNow()).toBe(150_000);
  // Audit events are append-only and outlive earlier runs, so the check is scoped to this run's wallet.
  const audit = await q("SELECT action, reason FROM admin_audit_events WHERE entity_type = 'wallet' AND entity_id = $1 AND actor_user_id = $2", [target.accountId, adminUserId]);
  expect(audit).toEqual([{ action: "wallet.adjust", reason: "Courier delay goodwill" }]);
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: both steps and the validation errors pass axe`, async ({ page }) => {
        test.setTimeout(90_000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await adjuster.signIn(page);
        await gotoHydrated(page, `${locale === "en" ? "/en" : ""}/admin/wallets/${target.id}`);
        await expect(page.locator('[data-slot="stat-balance"]')).toBeVisible();
        await page.locator('[data-slot="adjust-balance-button"]').click();
        await expect(dialog(page)).toBeVisible();
        const scan = async (name: string) => {
          await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
          const results = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
          expect(results.violations.map((v) => `${name} — ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
        };
        await scan("step one");
        await dialog(page).locator('button[type="submit"]').click(); // empty: both errors
        await expect(dialog(page).locator('[role="alert"]')).toHaveCount(2);
        await scan("step one with errors");
        await dialog(page).locator("#wallet-adjust-amount").fill("12000");
        await dialog(page).locator("#wallet-adjust-reason").fill("Goodwill gesture");
        await dialog(page).locator('button[type="submit"]').click();
        await expect(dialog(page).locator('[data-step="confirm"]')).toBeVisible();
        if (locale === "fa") await expect(dialog(page).locator('[data-slot="adjust-summary"]')).toContainText("افزودن ۱۲٬۰۰۰ تومان");
        await scan("step two");
      });
    }
  }
}
