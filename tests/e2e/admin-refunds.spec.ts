import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { openSignedIn, removeTestAccount } from "./support/profile-session";
import { expect, test } from "./support/test";
import { createOrderFactory } from "../fixtures/order-factory";

// The Refund panel and the wallet refund through the real server (refunds spec "The admin chooses the method",
// "Wallet refund", "Bank transfer"; matrix R1, R9, R10): the choice with its confirm, the wallet credit and the
// refunded order, the bank transfer's request for details (and the shopper seeing Refund details needed), the
// own-order and disabled-account cases, a view-only admin, orders that are not refundable, and axe in both
// locales, both colour schemes and two screen sizes. Fixtures go through the superuser connection.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial", timeout: 60_000 });

const SHOPPER = "+989125550303";
let admin: AdminAccount;
let viewer: AdminAccount;
let pool: pg.Pool;
let buyer: string;
let adminId: string;
let disabledBuyer: string;
const created = { orders: [] as string[] };
const ids: Record<string, string> = {};
const totals: Record<string, number> = {};

const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];
const stateOf = async (key: string) => (await q("SELECT state FROM orders WHERE id = $1", [ids[key]]))[0]!.state as string;
const credits = async (key: string) => q("SELECT amount_toman FROM wallet_ledger_entries WHERE order_id = $1 AND type = 'refund_credit'", [ids[key]]);

test.beforeAll(async () => {
  if (!process.env.DATABASE_ADMIN_URL) throw new Error("DATABASE_ADMIN_URL is needed to write order fixtures");
  admin = await createAdminAccount("+989125550301");
  viewer = await createAdminAccount("+989125550302", { permissions: ["view-orders"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_ADMIN_URL.replace(/\/[^/]*$/, `/${new URL(process.env.DATABASE_URL!).pathname.slice(1)}`) });
  await q("DELETE FROM users WHERE phone_e164 = $1", [SHOPPER]).catch(() => undefined);
  buyer = (await q("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name) VALUES ($1, now(), 'Sara', 'Rad') RETURNING id", [SHOPPER]))[0]!.id as string;
  disabledBuyer = (await q("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name, status) VALUES ('+989125550304', now(), 'Dina', 'Dis', 'disabled') RETURNING id"))[0]!.id as string;
  adminId = (await q("SELECT id FROM users WHERE phone_e164 = '+989125550301'"))[0]!.id as string;

  const f = createOrderFactory(q as never);
  const make = async (key: string, options: Parameters<typeof f.order>[0]) => {
    const order = await f.order(options);
    created.orders.push(order.id);
    ids[key] = order.id;
    totals[key] = order.payableTotalToman;
    await q("UPDATE orders SET purchaser_given_name = 'Sara', purchaser_family_name = 'Rad' WHERE id = $1", [order.id]);
    return order;
  };
  const cancelledPaid = { state: "cancelled", paidAt: new Date() } as const;
  await make("wallet", { userId: buyer, ...cancelledPaid, lines: [{ quantity: 2, unitPriceToman: 150_000 }] });
  await make("bank", { userId: buyer, ...cancelledPaid });
  await make("own", { userId: adminId, ...cancelledPaid });
  await make("disabled", { userId: disabledBuyer, ...cancelledPaid });
  await make("axe", { userId: buyer, ...cancelledPaid });
  await make("shipped", { userId: buyer, state: "shipped" });
  await make("unpaid", { userId: buyer, state: "cancelled", paidAt: null });
});

test.afterAll(async () => {
  const orderIds = created.orders;
  await q("DELETE FROM notification_outbox WHERE source_entity_id = ANY($1::text[])", [orderIds]).catch(() => undefined);
  await q("DELETE FROM notifications WHERE source_entity_id = ANY($1::text[])", [orderIds]).catch(() => undefined);
  const tables = ["wallet_ledger_entries", "order_refunds", "order_state_history", "order_items", "orders"];
  for (const table of tables) await q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`).catch(() => undefined);
  await q("DELETE FROM wallet_ledger_entries WHERE order_id = ANY($1)", [orderIds]).catch(() => undefined);
  await q("DELETE FROM order_refunds WHERE order_id = ANY($1)", [orderIds]).catch(() => undefined);
  await q("DELETE FROM order_state_history WHERE order_id = ANY($1)", [orderIds]).catch(() => undefined);
  await q("DELETE FROM order_items WHERE order_id = ANY($1)", [orderIds]).catch(() => undefined);
  await q("DELETE FROM orders WHERE id = ANY($1)", [orderIds]).catch(() => undefined);
  for (const table of tables) await q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`).catch(() => undefined);
  await q("DELETE FROM wallet_accounts WHERE user_id = ANY($1)", [[buyer, disabledBuyer]]).catch(() => undefined);
  await q("DELETE FROM users WHERE id = $1", [disabledBuyer]).catch(() => undefined);
  await q("DELETE FROM perfumes WHERE name_en = 'Factory perfume' AND id NOT IN (SELECT perfume_id FROM order_items)").catch(() => undefined);
  await q("DELETE FROM brands WHERE name_en LIKE 'Factory brand %' AND id NOT IN (SELECT brand_id FROM perfumes)").catch(() => undefined);
  await q("DELETE FROM media_objects WHERE object_key LIKE 'order-factory/%' AND id NOT IN (SELECT image_media_object_id FROM order_items)").catch(() => undefined);
  await pool?.end();
  await removeTestAccount(SHOPPER);
  await admin?.cleanup();
  await viewer?.cleanup();
});

const panel = (page: Page) => page.locator("[data-slot='refund-panel']");
const open = (page: Page, key: string, prefix = "/en") => gotoHydrated(page, `${prefix}/admin/orders/${ids[key]}`);

test("a refund-pending order offers the whole payable total to the wallet or by bank transfer, and shows Refund pending", async ({ page }) => {
  await admin.signIn(page);
  await open(page, "wallet");
  await expect(page.locator("[data-slot='order-badges'] [data-flag='refund-pending']")).toBeVisible();
  await expect(page.locator("[data-slot='next-step-line']")).toHaveText("Complete the refund");
  await expect(panel(page).locator("[data-slot='refund-amount']")).toHaveText(`Refund ${totals.wallet!.toLocaleString("en-US")} Toman`);
  await expect(panel(page).getByRole("button", { name: "Refund to wallet" })).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "Refund by bank transfer" })).toBeVisible();
  await expect(panel(page).locator("[data-slot='refund-disabled-warning']")).toHaveCount(0);
});

test("Refund to wallet asks for confirmation, credits once and refunds the order (R1)", async ({ page }) => {
  await admin.signIn(page);
  await open(page, "wallet");
  await panel(page).getByRole("button", { name: "Refund to wallet" }).click();
  const confirm = page.locator("[data-slot='refund-confirm-dialog']");
  await expect(confirm).toContainText("Sara Rad's wallet? The order becomes Refunded.");
  await confirm.getByRole("button", { name: "Credit wallet" }).click();
  await expect(page.getByText("Refunded to the wallet. The order is Refunded.")).toBeVisible();
  await expect(page.locator("[data-slot='order-badges'] [data-slot='order-state-badge']")).toHaveAttribute("data-state", "refunded");
  await expect(panel(page).locator("[data-slot='refund-status']")).toContainText("Credited to the shopper's wallet on");
  await expect(panel(page).locator("[data-slot='refund-actions']")).toHaveCount(0);
  expect(await stateOf("wallet")).toBe("refunded");
  expect((await credits("wallet")).map((r) => Number(r.amount_toman))).toEqual([totals.wallet]);
  expect((await q("SELECT event_key FROM notification_outbox WHERE source_entity_id = $1", [ids.wallet])).map((r) => r.event_key)).toEqual(["order.refund_completed"]);
  expect((await q("SELECT action FROM admin_audit_events WHERE entity_id = $1", [ids.wallet])).map((r) => r.action)).toContain("refund.wallet");
  // The API answers a repeat with the same result and posts no second credit.
  const again = await page.evaluate(async ([id]) => {
    const res = await fetch(`/api/v1/admin/orders/${id}/refund`, { method: "POST", headers: { "content-type": "application/json", origin: location.origin }, body: JSON.stringify({ method: "wallet", expectedState: "cancelled" }) });
    return { status: res.status, body: await res.json() };
  }, [ids.wallet]);
  expect(again.status).toBe(200);
  expect(again.body).toMatchObject({ orderId: ids.wallet, state: "refunded", refund: { method: "wallet", completed: true } });
  expect(await credits("wallet")).toHaveLength(1);
});

test("Refund by bank transfer asks the shopper for details, who then sees Refund details needed (R2 start)", async ({ page }) => {
  await admin.signIn(page);
  await open(page, "bank");
  await panel(page).getByRole("button", { name: "Refund by bank transfer" }).click();
  await page.locator("[data-slot='refund-confirm-dialog']").getByRole("button", { name: "Ask for details" }).click();
  await expect(page.getByText("Bank transfer chosen. The shopper was asked for their details.")).toBeVisible();
  await expect(panel(page).locator("[data-slot='refund-status']")).toContainText("Waiting for the shopper's card or IBAN details");
  // The choice is made: Record transfer waits for the details, and Switch to wallet refund is still open.
  await expect(panel(page).locator("[data-slot='refund-wallet']")).toHaveCount(0);
  await expect(panel(page).locator("[data-slot='refund-record']")).toBeDisabled();
  await expect(panel(page).locator("[data-slot='refund-switch']")).toBeVisible();
  await expect(page.locator("[data-slot='order-badges'] [data-flag='refund-details-needed']")).toBeVisible();
  expect(await stateOf("bank")).toBe("cancelled");
  expect(await credits("bank")).toEqual([]);
  expect((await q("SELECT event_key FROM notification_outbox WHERE source_entity_id = $1", [ids.bank])).map((r) => r.event_key)).toEqual(["order.refund_details_needed"]);
  expect((await q("SELECT action FROM admin_audit_events WHERE entity_id = $1", [ids.bank])).map((r) => r.action)).toEqual(["refund.choose_bank_transfer"]);
  // The shopper sees the label.
  for (const table of ["otp_send_events", "otp_challenges"]) await q(`DELETE FROM ${table} WHERE phone_e164 = $1`, [SHOPPER]);
  await openSignedIn(page, SHOPPER, `/en/profile/orders/${ids.bank}`);
  await expect(page.locator("[data-slot='order-detail-payment']")).toHaveText("Refund details needed");
});

test("an admin cannot refund their own order, and the API refuses it (R9)", async ({ page }) => {
  await admin.signIn(page);
  await open(page, "own");
  await expect(panel(page).locator("[data-slot='refund-own-order']")).toHaveText("Another admin must refund your own order.");
  await expect(panel(page).locator("[data-slot='refund-actions']")).toHaveCount(0);
  const result = await page.evaluate(async (id) => {
    const res = await fetch(`/api/v1/admin/orders/${id}/refund`, { method: "POST", headers: { "content-type": "application/json", origin: location.origin }, body: JSON.stringify({ method: "wallet", expectedState: "cancelled" }) });
    return { status: res.status, code: (await res.json()).data?.code };
  }, ids.own);
  expect(result).toEqual({ status: 403, code: "own_order" });
  expect(await stateOf("own")).toBe("cancelled");
});

test("a disabled purchaser shows the warning and the wallet refund still works (R9)", async ({ page }) => {
  await admin.signIn(page);
  await open(page, "disabled");
  await expect(panel(page).locator("[data-slot='refund-disabled-warning']")).toContainText("This account is disabled; they can't use wallet funds until it's enabled.");
  await panel(page).getByRole("button", { name: "Refund to wallet" }).click();
  await page.locator("[data-slot='refund-confirm-dialog']").getByRole("button", { name: "Credit wallet" }).click();
  await expect(page.locator("[data-slot='order-badges'] [data-slot='order-state-badge']")).toHaveAttribute("data-state", "refunded");
  expect(await credits("disabled")).toHaveLength(1);
});

test("a stale page learns the order changed instead of refunding twice", async ({ page }) => {
  await admin.signIn(page);
  await open(page, "axe");
  // Another admin chose the bank transfer while this page still offered both methods.
  await q("INSERT INTO order_refunds (order_id, amount_toman, method, approved_by) VALUES ($1, $2, 'bank_transfer', $3)", [ids.axe, totals.axe, adminId]);
  await panel(page).getByRole("button", { name: "Refund to wallet" }).click();
  await page.locator("[data-slot='refund-confirm-dialog']").getByRole("button", { name: "Credit wallet" }).click();
  await expect(page.getByText("This order changed. Here's its current status.")).toBeVisible();
  await expect(panel(page).locator("[data-slot='refund-status']")).toContainText("Waiting for the shopper's card or IBAN details");
  await q("DELETE FROM order_refunds WHERE order_id = $1", [ids.axe]);
  expect(await credits("axe")).toEqual([]);
});

test("a view-only admin sees the panel without actions; shipped and unpaid cancelled orders have none (R10)", async ({ page }) => {
  await viewer.signIn(page);
  await open(page, "axe");
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).locator("[data-slot='refund-actions']")).toHaveCount(0);
  await expect(panel(page).locator("[data-slot='refund-no-permission']")).toBeVisible();
  const status = await page.evaluate(async (id) => (await fetch(`/api/v1/admin/orders/${id}/refund`, { method: "POST", headers: { "content-type": "application/json", origin: location.origin }, body: JSON.stringify({ method: "wallet", expectedState: "cancelled" }) })).status, ids.axe);
  expect(status).toBe(403);
  await admin.signIn(page);
  for (const key of ["shipped", "unpaid"]) {
    await open(page, key);
    await expect(page.locator("[data-slot='order-badges']")).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    const refused = await page.evaluate(async ([id, state]) => {
      const res = await fetch(`/api/v1/admin/orders/${id}/refund`, { method: "POST", headers: { "content-type": "application/json", origin: location.origin }, body: JSON.stringify({ method: "wallet", expectedState: state }) });
      return { status: res.status, code: (await res.json()).data?.code };
    }, [ids[key], key === "shipped" ? "shipped" : "cancelled"]);
    expect(refused).toEqual({ status: 409, code: "invalid_transition" });
  }
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the Refund panel and its confirm pass axe, in the right direction`, async ({ page }) => {
        test.setTimeout(90_000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await admin.signIn(page);
        const prefix = locale === "en" ? "/en" : "";
        await open(page, "axe", prefix);
        await expect(panel(page)).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
        expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(scheme === "dark");
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        await page.waitForFunction(() => document.getAnimations().length === 0);
        const scan = async () => (await new AxeBuilder({ page }).exclude("[data-slot='breadcrumb-item']").analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
        expect(await scan()).toEqual([]);
        await panel(page).locator("[data-slot='refund-wallet']").click();
        await expect(page.locator("[data-slot='refund-confirm-dialog']")).toBeVisible();
        await page.waitForFunction(() => document.getAnimations().length === 0);
        expect(await scan()).toEqual([]);
      });
    }
  }
}
