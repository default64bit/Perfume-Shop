import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The admin wallet detail page through the real server (admin-wallets spec "Wallet detail page"):
// header and balances, holds, pending payments and their reconciliation link, the history with the
// adjusting admin, the permission variants, the no-wallet user, the states, and axe in both locales,
// both colour schemes and two screen sizes. The money tables are append-only for the app role, so the
// fixtures are written and removed through the superuser connection (DATABASE_ADMIN_URL).
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `e2ewd${Date.now()}`;
const ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
let superAdmin: AdminAccount;
let readsOnly: AdminAccount;
let noReconciliation: AdminAccount;
let pool: pg.Pool;
const ids: Record<string, string> = {};
const userIds: string[] = [];
let sara: { id: string; phone: string };

const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];
const local = (e164: string) => `0${e164.slice(3, 6)} ${e164.slice(6, 9)} ${e164.slice(9)}`;
const at = (minutes: number) => new Date(Date.UTC(2026, 0, 10, 12, minutes));

test.beforeAll(async () => {
  if (!process.env.DATABASE_ADMIN_URL) throw new Error("DATABASE_ADMIN_URL is needed to write ledger fixtures");
  superAdmin = await createAdminAccount("+989125550281");
  readsOnly = await createAdminAccount("+989125550282", { permissions: ["view-wallets"] });
  noReconciliation = await createAdminAccount("+989125550283", { permissions: ["view-wallets", "view-wallet-transactions"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_ADMIN_URL.replace(/\/[^/]*$/, `/${new URL(process.env.DATABASE_URL!).pathname.slice(1)}`) });
  const f = createWalletFactory(q);
  const reviewer = await f.user();
  await q("UPDATE users SET given_name = 'Mina', family_name = 'Admin' WHERE id = $1", [reviewer]);
  userIds.push(reviewer);

  // Sara: a wallet with a hold, a waiting top-up, two open cases and a short history.
  const saraId = await f.user();
  userIds.push(saraId);
  await q("UPDATE users SET given_name = $2, family_name = 'Rad' WHERE id = $1", [saraId, `${TAG}Sara`]);
  const accountId = await f.account({ userId: saraId });
  await f.post({ accountId, type: "topup_credit", amountToman: 1_000_000, createdAt: at(0) });
  await f.post({ accountId, type: "order_debit", amountToman: -150_000, createdAt: at(10) });
  await f.post({ accountId, type: "adjustment", amountToman: 650_000, actorUserId: reviewer, reason: "Courier delay goodwill", createdAt: at(20) });
  await f.hold({ accountId, amountToman: 200_000 });
  await f.intent({ userId: saraId, status: "open", deadlineAt: new Date(Date.now() + 10 * 60_000), redirectCount: 2, amountToman: 120_000 });
  const topupIntent = await f.intent({ userId: saraId, status: "expired", deadlineAt: at(-60) });
  await f.reconciliationCase({ intentId: topupIntent, reason: "no_callback", amountToman: 90_000 });
  const orderIntent = await f.intent({ userId: saraId, kind: "order", status: "expired", deadlineAt: at(-60) });
  await f.reconciliationCase({ intentId: orderIntent, kind: "order", reason: "late_success", amountToman: 77_000 });
  const [orderNo] = await q("SELECT o.order_number FROM payment_intents i JOIN orders o ON o.id = i.order_id WHERE i.id = $1", [orderIntent]);
  ids.orderCaseNumber = String(orderNo!.order_number);
  sara = { id: saraId, phone: String((await q("SELECT phone_e164 FROM users WHERE id = $1", [saraId]))[0]!.phone_e164) };

  // A user with 25 ledger entries, for the history pages.
  const pagedId = await f.user();
  userIds.push(pagedId);
  await q("UPDATE users SET given_name = $2 WHERE id = $1", [pagedId, `${TAG}Paged`]);
  const pagedAccount = await f.account({ userId: pagedId });
  for (let i = 0; i < 25; i += 1) await f.post({ accountId: pagedAccount, type: "topup_credit", amountToman: 1_000, createdAt: at(i) });
  ids.paged = pagedId;

  // A user who never had a wallet.
  const bare = await f.user();
  userIds.push(bare);
  await q("UPDATE users SET given_name = $2, status = 'disabled' WHERE id = $1", [bare, `${TAG}Bare`]);
  ids.bare = bare;
});
test.afterAll(async () => {
  // Children first, with the append-only triggers off for each table (superuser connection).
  const accounts = "SELECT id FROM wallet_accounts WHERE user_id = ANY($1)";
  const intents = "SELECT id FROM payment_intents WHERE user_id = ANY($1)";
  const orders = "SELECT id FROM orders WHERE user_id = ANY($1)";
  const removals: [string, string][] = [
    ["payment_reconciliation_cases", `payment_intent_id IN (${intents})`],
    ["wallet_holds", `wallet_account_id IN (${accounts})`],
    ["wallet_ledger_entries", `wallet_account_id IN (${accounts})`],
    ["payment_attempts", `intent_id IN (${intents})`],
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
  await q("DELETE FROM users WHERE id = ANY($1)", [userIds]);
  await pool?.end();
  await superAdmin?.cleanup();
  await readsOnly?.cleanup();
  await noReconciliation?.cleanup();
});

const stat = (page: Page, key: string) => page.locator(`[data-slot="stat-${key}"]`);
const historyRows = (page: Page) => page.locator('[data-slot="wallet-history"] tbody tr');

test("header, balances, holds, pending payments with the reconciliation link, and the history with the adjusting admin", async ({ page }) => {
  await superAdmin.signIn(page);
  await gotoHydrated(page, `/en/admin/wallets/${sara.id}?q=${TAG}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${TAG}Sara Rad`);
  await expect(page.locator('[data-slot="wallet-user"] [dir=ltr]')).toHaveText(local(sara.phone));
  await expect(stat(page, "balance")).toHaveText("1,500,000 Toman");
  await expect(stat(page, "held")).toHaveText("200,000 Toman");
  await expect(stat(page, "spendable")).toHaveText("1,300,000 Toman");

  const holds = page.locator('[data-slot="wallet-holds"] tbody tr');
  await expect(holds).toHaveCount(1);
  await expect(holds.first()).toContainText("200,000 Toman");
  await expect(holds.first()).toContainText(/Order \d+/);

  const pending = page.locator('[data-slot="wallet-pending"]');
  await expect(pending.locator('[data-slot="pending-topups"] tbody tr')).toHaveCount(1);
  await expect(pending.locator('[data-slot="pending-topups"]')).toContainText("120,000 Toman");
  await expect(pending.locator('[data-slot="pending-topups"]')).toContainText("2 of 3");
  const cases = pending.locator('[data-slot="open-case"]');
  await expect(cases).toHaveCount(2); // both kinds and reasons are listed
  await expect(cases.filter({ hasText: "Paid after the deadline" })).toContainText(`Order ${ids.orderCaseNumber}`);
  await expect(cases.filter({ hasText: "No answer from the gateway" })).toContainText("90,000 Toman");
  await expect(pending.getByRole("link", { name: "Open in Payment reconciliation" })).toHaveCount(2);
  await expect(pending.getByRole("link", { name: "Open in Payment reconciliation" }).first()).toHaveAttribute("href", /^\/en\/admin\/payment-reconciliation\?case=[0-9a-f-]{36}$/);

  // History: newest first, labels as the shopper's, direction as text, balance after, the adjuster named.
  await expect(historyRows(page)).toHaveCount(3);
  await expect(historyRows(page).nth(0)).toContainText("Shop adjustment");
  await expect(historyRows(page).nth(0)).toContainText("+650,000");
  await expect(historyRows(page).nth(0)).toContainText("Increase");
  await expect(historyRows(page).nth(0)).toContainText("1,500,000 Toman"); // balance after
  await expect(historyRows(page).nth(0)).toContainText("Courier delay goodwill · by Mina Admin");
  await expect(historyRows(page).nth(1)).toContainText("Order payment");
  await expect(historyRows(page).nth(1)).toContainText("−150,000");
  await expect(historyRows(page).nth(1)).toContainText("Decrease");
  await expect(historyRows(page).nth(1)).toContainText(/Order \d+/);
  await expect(historyRows(page).nth(2)).toContainText("Wallet top-up");
  await expect(page.locator('[data-slot="wallet-history"] [data-direction="decrease"]')).toHaveCount(1);

  // The breadcrumb: Sales › Wallets (back to the list as it was left) › the name.
  const crumbs = page.getByRole("navigation", { name: "breadcrumb" }).first();
  await expect(crumbs).toContainText("Sales");
  await expect(crumbs.getByRole("link", { name: "Wallets" })).toHaveAttribute("href", `/en/admin/wallets?q=${TAG}`);
  await expect(crumbs.locator('[aria-current="page"]')).toHaveText(`${TAG}Sara Rad`);
  await crumbs.getByRole("link", { name: "Wallets" }).click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/wallets\\?q=${TAG}$`));
});

test("the history pages by 20 with historyPage in the URL, and a page past the end moves to the last", async ({ page }) => {
  await superAdmin.signIn(page);
  await gotoHydrated(page, `/en/admin/wallets/${ids.paged}`);
  await expect(historyRows(page)).toHaveCount(20);
  await page.locator('[data-slot="wallet-history"]').getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/historyPage=2/);
  await expect(historyRows(page)).toHaveCount(5);
  await page.locator('[data-slot="wallet-history"]').getByRole("button", { name: "Previous" }).click();
  await expect(page).not.toHaveURL(/historyPage/);
  await expect(historyRows(page)).toHaveCount(20);
  await gotoHydrated(page, `/en/admin/wallets/${ids.paged}?historyPage=9`);
  await expect(page).toHaveURL(/historyPage=2/);
  await expect(historyRows(page)).toHaveCount(5);
});

test("a user with no wallet row shows zeros, no holds, no history, and no pending section", async ({ page }) => {
  await superAdmin.signIn(page);
  await gotoHydrated(page, `/en/admin/wallets/${ids.bare}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${TAG}Bare`);
  await expect(page.getByText("Disabled")).toBeVisible();
  for (const key of ["balance", "held", "spendable"]) await expect(stat(page, key)).toHaveText("0 Toman");
  await expect(page.getByText("No funds on hold")).toBeVisible();
  await expect(page.getByText("No transactions yet")).toBeVisible();
  await expect(page.locator('[data-slot="wallet-pending"]')).toHaveCount(0);
  expect((await q("SELECT count(*)::int AS n FROM wallet_accounts WHERE user_id = $1", [ids.bare]))[0]!.n).toBe(0);
});

test("without view-wallet-transactions a muted note replaces the history and no request is made; without view-payment-reconciliation the link is absent", async ({ page }) => {
  await readsOnly.signIn(page);
  let historyRequests = 0;
  page.on("request", (request) => request.url().includes("/transactions") && (historyRequests += 1));
  await gotoHydrated(page, `/en/admin/wallets/${sara.id}`);
  await expect(stat(page, "balance")).toHaveText("1,500,000 Toman"); // balances, holds and pending stay visible
  await expect(page.locator('[data-slot="wallet-holds"] tbody tr')).toHaveCount(1);
  await expect(page.locator('[data-slot="open-case"]')).toHaveCount(2);
  await expect(page.locator('[data-slot="history-permission-note"]')).toHaveText("You don't have permission to see transactions");
  await expect(historyRows(page)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open in Payment reconciliation" })).toHaveCount(0);
  expect(historyRequests).toBe(0);
  expect(await page.evaluate(async (id) => (await fetch(`/api/v1/admin/wallets/${id}/transactions`)).status, sara.id)).toBe(403);

  await noReconciliation.signIn(page);
  await gotoHydrated(page, `/en/admin/wallets/${sara.id}`);
  await expect(historyRows(page)).toHaveCount(3);
  await expect(page.getByRole("link", { name: "Open in Payment reconciliation" })).toHaveCount(0);
  await expect(page.locator('[data-slot="open-case"]')).toHaveCount(2);
});

test("an unknown customer shows the not-found message, for a missing id and for a malformed one", async ({ page }) => {
  await superAdmin.signIn(page);
  for (const id of [ID, "not-a-user"]) {
    await gotoHydrated(page, `/en/admin/wallets/${id}`);
    await expect(page.locator('[data-slot="wallet-not-found"]')).toContainText("Customer not found");
    await expect(page.getByRole("link", { name: "Back to wallets" })).toHaveAttribute("href", "/en/admin/wallets");
  }
});

test("the sections load and fail on their own: skeletons, then Retry on each", async ({ page }) => {
  await superAdmin.signIn(page);
  // Skeletons while both queries are held.
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/api\/v1\/admin\/wallets\/[^/]+(\/transactions)?(\?.*)?$/, async (route) => {
    await gate;
    await route.continue();
  });
  await gotoHydrated(page, `/en/admin/wallets/${sara.id}`);
  await expect(page.locator('[data-slot="wallet-loading"]')).toBeVisible();
  await expect(page.locator('[data-slot="history-loading"]')).toBeVisible();
  release();
  await expect(stat(page, "balance")).toBeVisible();
  await page.unrouteAll();

  // The history fails alone: the balances stay, the history shows its own Retry.
  let failHistory = true;
  await page.route(/\/api\/v1\/admin\/wallets\/[^/]+\/transactions(\?.*)?$/, (route) => (failHistory ? route.fulfill({ status: 500, json: { statusCode: 500, data: { code: "internal_error" } } }) : route.continue()));
  await gotoHydrated(page, `/en/admin/wallets/${sara.id}`);
  await expect(stat(page, "balance")).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "Transactions could not be loaded." })).toBeVisible();
  failHistory = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(historyRows(page)).toHaveCount(3);
  await page.unrouteAll();

  // The wallet fails: its own alert and Retry, while the history is independent.
  let failDetail = true;
  await page.route(new RegExp(`/api/v1/admin/wallets/${sara.id}(\\?.*)?$`), (route) => (failDetail ? route.fulfill({ status: 500, json: { statusCode: 500, data: { code: "internal_error" } } }) : route.continue()));
  await gotoHydrated(page, `/en/admin/wallets/${sara.id}`);
  await expect(page.getByRole("alert").filter({ hasText: "This wallet could not be loaded." })).toBeVisible();
  await expect(historyRows(page)).toHaveCount(3);
  failDetail = false;
  await page.locator('[data-slot="wallet-load-error"]').getByRole("button", { name: "Retry" }).click();
  await expect(stat(page, "balance")).toBeVisible();
});

test("the wallet refetches when the window regains focus, and never polls", async ({ page }) => {
  await superAdmin.signIn(page);
  const requests: string[] = [];
  page.on("request", (request) => new RegExp(`/api/v1/admin/wallets/${sara.id}$`).test(new URL(request.url()).pathname) && requests.push(request.url()));
  await gotoHydrated(page, `/en/admin/wallets/${sara.id}`);
  await expect(stat(page, "balance")).toBeVisible();
  const afterLoad = requests.length;
  await page.waitForTimeout(3_000);
  expect(requests.length).toBe(afterLoad); // no polling
  await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(() => requests.length).toBeGreaterThan(afterLoad);
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the page passes axe with the reconciliation link and with the permission note`, async ({ page }) => {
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
        await gotoHydrated(page, `${prefix}/admin/wallets/${sara.id}`);
        await expect(historyRows(page)).toHaveCount(3);
        await expect(page.locator('[data-slot="open-case"]')).toHaveCount(2);
        if (locale === "fa") await expect(stat(page, "balance")).toHaveText("۱٬۵۰۰٬۰۰۰ تومان");
        await expect(page.getByRole("link", { name: locale === "fa" ? "باز کردن در تطبیق پرداخت‌ها" : "Open in Payment reconciliation" }).first()).toBeVisible();
        await scan("with link and history");
        await readsOnly.signIn(page);
        await gotoHydrated(page, `${prefix}/admin/wallets/${sara.id}`);
        await expect(page.locator('[data-slot="history-permission-note"]')).toBeVisible();
        await scan("with permission note");
      });
    }
  }
}
