import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { openSignedIn, removeTestAccount } from "./support/profile-session";
import { expect, test } from "./support/test";
import { createOrderFactory } from "../fixtures/order-factory";
import { encryptField, parseFieldKeys } from "../../server/utils/field-encryption";
import { randomUUID } from "node:crypto";

// Bank-transfer refunds through the real server (refunds spec "Bank transfer", "Refund details form", "Encryption
// and reveal"; matrix R2 to R8): the admin chooses the transfer, the shopper adds a card or IBAN in their order
// dialog, the admin reveals it (audited, hidden again), records the transfer, or switches to the wallet while no
// details exist; no value reaches the audit log; and axe for the shopper step and the admin panel in both locales,
// both colour schemes and two screen sizes. Fixtures go through the superuser connection.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial", timeout: 60_000 });

const SHOPPER = "+989125550319";
const IBAN = "IR062960000000100324200001";
const HOLDER = "Sara Rad Holder";
let admin: AdminAccount;
let reviewer: AdminAccount;
let pool: pg.Pool;
let buyer: string;
const created = { orders: [] as string[] };
const ids: Record<string, string> = {};
const totals: Record<string, number> = {};

const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];
const stateOf = async (key: string) => (await q("SELECT state FROM orders WHERE id = $1", [ids[key]]))[0]!.state as string;
// Audit events are append-only and outlive a run, so a count is always taken for this run's own entity.
const audits = (action: string, entity?: string) => q("SELECT change_summary, reason FROM admin_audit_events WHERE action = $1 AND ($2::text IS NULL OR entity_id = $2)", [action, entity ?? null]);

test.beforeAll(async () => {
  if (!process.env.DATABASE_ADMIN_URL) throw new Error("DATABASE_ADMIN_URL is needed to write order fixtures");
  admin = await createAdminAccount("+989125550311");
  reviewer = await createAdminAccount("+989125550312", { permissions: ["view-orders", "issue-refunds"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_ADMIN_URL.replace(/\/[^/]*$/, `/${new URL(process.env.DATABASE_URL!).pathname.slice(1)}`) });
  await q("DELETE FROM users WHERE phone_e164 = $1", [SHOPPER]).catch(() => undefined);
  buyer = (await q("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name) VALUES ($1, now(), 'Sara', 'Rad') RETURNING id", [SHOPPER]))[0]!.id as string;
  const adminUser = (await q("SELECT id FROM users WHERE phone_e164 = '+989125550311'"))[0]!.id as string;

  const f = createOrderFactory(q as never);
  const make = async (key: string, bank: "none" | "awaiting" | "details") => {
    const order = await f.order({ userId: buyer, state: "cancelled", paidAt: new Date() });
    created.orders.push(order.id);
    ids[key] = order.id;
    totals[key] = order.payableTotalToman;
    await q("UPDATE orders SET purchaser_given_name = 'Sara', purchaser_family_name = 'Rad', purchaser_phone_snapshot = $2 WHERE id = $1", [order.id, SHOPPER]);
    if (bank === "none") return;
    const refund = (await q("INSERT INTO order_refunds (order_id, amount_toman, method, approved_by) VALUES ($1,$2,'bank_transfer',$3) RETURNING id", [order.id, order.payableTotalToman, adminUser]))[0]!.id as string;
    if (bank === "details") {
      // The same envelope the app writes, with the key the dev server reads.
      const keys = parseFieldKeys({ key: process.env.NUXT_REFUND_DESTINATION_ENCRYPTION_KEY!, ...(process.env.NUXT_REFUND_DESTINATION_ENCRYPTION_KEY_VERSION ? { version: process.env.NUXT_REFUND_DESTINATION_ENCRYPTION_KEY_VERSION } : {}) });
      const id = randomUUID();
      await q("INSERT INTO refund_destinations (id, user_id, kind, envelope) VALUES ($1,$2,'iban',$3)", [id, buyer, encryptField(keys, JSON.stringify({ value: IBAN, holderName: HOLDER }), { rowId: id, userId: buyer })]);
      await q("UPDATE order_refunds SET refund_destination_id = $1 WHERE id = $2", [id, refund]);
    }
  };
  await make("flow", "none");
  await make("switch", "awaiting");
  await make("record", "details");
  await make("axeAdmin", "details");
  await make("axeShopper", "awaiting");
});

test.afterAll(async () => {
  const orderIds = created.orders;
  await q("DELETE FROM notification_outbox WHERE source_entity_id = ANY($1::text[])", [orderIds]).catch(() => undefined);
  await q("DELETE FROM notifications WHERE source_entity_id = ANY($1::text[]) OR source_entity_id IN (SELECT id::text FROM order_refunds WHERE order_id = ANY($2))", [orderIds, orderIds]).catch(() => undefined);
  const tables = ["wallet_ledger_entries", "order_refunds", "refund_destinations", "order_state_history", "order_items", "orders"];
  for (const table of tables) await q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`).catch(() => undefined);
  await q("DELETE FROM wallet_ledger_entries WHERE order_id = ANY($1)", [orderIds]).catch(() => undefined);
  await q("DELETE FROM order_refunds WHERE order_id = ANY($1)", [orderIds]).catch(() => undefined);
  await q("DELETE FROM refund_destinations WHERE user_id = $1", [buyer]).catch(() => undefined);
  await q("DELETE FROM order_state_history WHERE order_id = ANY($1)", [orderIds]).catch(() => undefined);
  await q("DELETE FROM order_items WHERE order_id = ANY($1)", [orderIds]).catch(() => undefined);
  await q("DELETE FROM orders WHERE id = ANY($1)", [orderIds]).catch(() => undefined);
  for (const table of tables) await q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`).catch(() => undefined);
  await q("DELETE FROM wallet_accounts WHERE user_id = $1", [buyer]).catch(() => undefined);
  await q("DELETE FROM perfumes WHERE name_en = 'Factory perfume' AND id NOT IN (SELECT perfume_id FROM order_items)").catch(() => undefined);
  await q("DELETE FROM brands WHERE name_en LIKE 'Factory brand %' AND id NOT IN (SELECT brand_id FROM perfumes)").catch(() => undefined);
  await q("DELETE FROM media_objects WHERE object_key LIKE 'order-factory/%' AND id NOT IN (SELECT image_media_object_id FROM order_items)").catch(() => undefined);
  await pool?.end();
  await removeTestAccount(SHOPPER);
  await admin?.cleanup();
  await reviewer?.cleanup();
});

let flowDestination = "";
const destinationOf = () => flowDestination;
const panel = (page: Page) => page.locator("[data-slot='refund-panel']");
const dialog = (page: Page) => page.locator("[data-slot='responsive-dialog']");
const open = (page: Page, key: string, prefix = "/en") => gotoHydrated(page, `${prefix}/admin/orders/${ids[key]}`);
async function asShopper(page: Page, path: string) {
  for (const table of ["otp_send_events", "otp_challenges"]) await q(`DELETE FROM ${table} WHERE phone_e164 = $1`, [SHOPPER]);
  await openSignedIn(page, SHOPPER, path);
}

test("the admin chooses a bank transfer; the shopper adds an IBAN in a second step and sees only 'added on' (R2, R5, R6)", async ({ page }) => {
  await admin.signIn(page);
  await open(page, "flow");
  await panel(page).getByRole("button", { name: "Refund by bank transfer" }).click();
  await page.locator("[data-slot='refund-confirm-dialog']").getByRole("button", { name: "Ask for details" }).click();
  await expect(panel(page).locator("[data-slot='refund-status']")).toContainText("Waiting for the shopper's card or IBAN details");
  await expect(panel(page).locator("[data-slot='refund-record']")).toBeDisabled();
  await expect(panel(page).locator("[data-slot='refund-switch']")).toBeVisible();

  await asShopper(page, `/en/profile/orders/${ids.flow}`);
  await expect(page.locator("[data-slot='order-detail-payment']")).toHaveText("Refund details needed");
  await dialog(page).locator("[data-slot='order-refund-details']").click();
  const form = page.locator("[data-slot='order-refund-form']");
  await expect(form.locator("[data-slot='refund-safety-note']")).toHaveText("The card or account should be in your name. We never ask for your PIN, CVV or expiry date.");
  await expect(page.getByText(/cvv/i).first()).toBeVisible();
  await expect(form.locator("input[name*='cvv' i], input[name*='pin' i], input[name*='expir' i]")).toHaveCount(0);
  // Invalid values show errors and nothing is sent.
  await form.getByText("IBAN (Sheba)").click();
  await form.getByLabel("IBAN number").fill("IR062960000000100324200002");
  await form.getByLabel("Account holder name").fill("S");
  await form.getByRole("button", { name: "Save refund details" }).click();
  await expect(form.locator("[data-slot='text-field-error']").first()).toHaveText("Enter a valid IBAN: IR followed by 24 digits.");
  await expect(form.locator("[data-slot='text-field-error']").nth(1)).toHaveText("Enter at least 2 characters.");
  expect((await q("SELECT refund_destination_id FROM order_refunds WHERE order_id = $1", [ids.flow]))[0]!.refund_destination_id).toBeNull();
  // A valid IBAN without `IR`, with spaces and Persian digits.
  await form.getByLabel("IBAN number").fill("۰۶ 2960 0000 0010 0324 2000 01");
  await form.getByLabel("Account holder name").fill(HOLDER);
  await form.getByRole("button", { name: "Save refund details" }).click();
  await expect(dialog(page).locator("[data-slot='order-refund-details-note']")).toContainText("IBAN added on");
  await expect(dialog(page).locator("[data-slot='order-refund-details']")).toHaveText("Change refund details");
  await expect(dialog(page)).not.toContainText(IBAN);
  await expect(dialog(page)).not.toContainText(IBAN.slice(2));
  const [stored] = await q("SELECT d.kind, d.envelope FROM refund_destinations d JOIN order_refunds r ON r.refund_destination_id = d.id WHERE r.order_id = $1", [ids.flow]);
  expect(stored!.kind).toBe("iban");
  expect((stored!.envelope as Buffer).includes(Buffer.from(IBAN))).toBe(false);
  flowDestination = (await q("SELECT refund_destination_id FROM order_refunds WHERE order_id = $1", [ids.flow]))[0]!.refund_destination_id as string;
  expect((await q("SELECT type FROM notifications WHERE type = 'refund.details_added'")).length).toBeGreaterThanOrEqual(1);
});

test("the admin sees 'IBAN added', reveals it with an audit event, and it hides again (R8)", async ({ page }) => {
  await page.clock.install();
  await admin.signIn(page);
  await open(page, "flow");
  await expect(panel(page).locator("[data-slot='refund-destination-line']")).toContainText("IBAN added");
  await expect(panel(page)).not.toContainText(IBAN);
  const before = (await audits("refund_destination.reveal", destinationOf())).length;
  await panel(page).locator("[data-slot='refund-reveal']").click();
  await expect(panel(page).locator("[data-slot='revealed-value']")).toHaveText(IBAN);
  await expect(panel(page).locator("[data-slot='revealed-holder']")).toHaveText(HOLDER);
  expect((await audits("refund_destination.reveal", destinationOf())).length).toBe(before + 1);
  // It hides on demand and after a minute; every reveal is audited.
  await panel(page).locator("[data-slot='refund-hide']").click();
  await expect(panel(page).locator("[data-slot='refund-revealed']")).toHaveCount(0);
  await panel(page).locator("[data-slot='refund-reveal']").click();
  await expect(panel(page).locator("[data-slot='revealed-value']")).toBeVisible();
  await page.clock.fastForward(61_000);
  await expect(panel(page).locator("[data-slot='refund-revealed']")).toHaveCount(0);
  expect((await audits("refund_destination.reveal", destinationOf())).length).toBe(before + 2);
  const everything = JSON.stringify(await q("SELECT * FROM admin_audit_events WHERE entity_id = ANY($1::text[])", [[ids.flow, ids.record, ids.switch, flowDestination]]));
  expect(everything).not.toContain(IBAN);
  expect(everything).not.toContain(HOLDER);
});

test("an admin without view-refund-destinations gets the permission note and the API refuses a reveal (R8)", async ({ page }) => {
  await reviewer.signIn(page);
  await open(page, "flow");
  await expect(panel(page).locator("[data-slot='refund-no-reveal']")).toHaveText("You don't have permission to see refund details.");
  await expect(panel(page).locator("[data-slot='refund-reveal']")).toHaveCount(0);
  const status = await page.evaluate(async (id) => (await fetch(`/api/v1/admin/orders/${id}/refund/destination/reveal`, { method: "POST", headers: { origin: location.origin } })).status, ids.flow);
  expect(status).toBe(403);
});

test("Record transfer validates the date and reference, then refunds the order and the shopper can no longer change details (R2, R3)", async ({ page }) => {
  await admin.signIn(page);
  await open(page, "record");
  await expect(panel(page).locator("[data-slot='refund-switch']")).toHaveCount(0);
  await panel(page).locator("[data-slot='refund-record']").click();
  const dialogEl = page.locator("[data-slot='record-transfer-dialog']");
  await expect(dialogEl.locator("[data-slot='record-amount']")).toContainText(totals.record!.toLocaleString("en-US"));
  await dialogEl.getByRole("button", { name: "Record transfer" }).click();
  await expect(dialogEl.getByRole("alert").first()).toHaveText("Required.");
  await dialogEl.getByLabel("Bank reference").fill("  BANK-REF-901  ");
  await dialogEl.getByRole("button", { name: "Record transfer" }).click();
  await expect(page.getByText("Transfer recorded. The order is Refunded.")).toBeVisible();
  await expect(page.locator("[data-slot='order-badges'] [data-slot='order-state-badge']")).toHaveAttribute("data-state", "refunded");
  await expect(panel(page).locator("[data-slot='refund-status']")).toContainText("Refunded by bank transfer on");
  await expect(panel(page).locator("[data-slot='refund-status']")).toContainText("BANK-REF-901");
  expect(await stateOf("record")).toBe("refunded");
  const [event] = await audits("refund.record_transfer", ids.record);
  expect(JSON.stringify(event)).toContain("BANK-REF-901");
  expect(JSON.stringify(event)).not.toContain(IBAN);
  expect((await q("SELECT event_key FROM notification_outbox WHERE source_entity_id = $1", [ids.record])).map((r) => r.event_key)).toEqual(["order.refund_completed"]);
  const again = await page.evaluate(async (id) => {
    const res = await fetch(`/api/v1/admin/orders/${id}/refund/complete`, { method: "POST", headers: { "content-type": "application/json", origin: location.origin }, body: JSON.stringify({ externalReference: "X", transferredOn: new Date().toISOString().slice(0, 10) }) });
    return { status: res.status, code: (await res.json()).data?.code };
  }, ids.record);
  expect(again).toEqual({ status: 409, code: "refund_already_completed" });

  await asShopper(page, `/en/profile/orders/${ids.record}`);
  await expect(dialog(page).locator("[data-slot='order-refund-details-note']")).toContainText("IBAN added on");
  await expect(dialog(page).locator("[data-slot='order-refund-details']")).toHaveCount(0);
  const refused = await page.evaluate(async (id) => {
    const res = await fetch(`/api/v1/me/orders/${id}/refund-destination`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "iban", value: "IR062960000000100324200001", holderName: "Someone Else" }) });
    return { status: res.status, code: (await res.json()).data?.code };
  }, ids.record);
  expect(refused).toEqual({ status: 409, code: "refund_destination_not_needed" });
});

test("Switch to wallet refund works while no details exist and credits once (R4)", async ({ page }) => {
  await admin.signIn(page);
  await open(page, "switch");
  await panel(page).locator("[data-slot='refund-switch']").click();
  const confirm = page.locator("[data-slot='refund-confirm-dialog']");
  await expect(confirm).toContainText("Credit");
  await confirm.getByRole("button", { name: "Credit wallet" }).click();
  await expect(page.getByText("Switched to a wallet refund. The order is Refunded.")).toBeVisible();
  await expect(page.locator("[data-slot='order-badges'] [data-slot='order-state-badge']")).toHaveAttribute("data-state", "refunded");
  expect(await stateOf("switch")).toBe("refunded");
  expect((await q("SELECT amount_toman FROM wallet_ledger_entries WHERE order_id = $1 AND type = 'refund_credit'", [ids.switch])).map((r) => Number(r.amount_toman))).toEqual([totals.switch]);
  expect((await audits("refund.switch_to_wallet", ids.switch)).length).toBe(1);
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the Refund panel, its record dialog and the shopper's details step pass axe, in the right direction`, async ({ page }) => {
        test.setTimeout(120_000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await admin.signIn(page);
        const prefix = locale === "en" ? "/en" : "";
        const scan = async (contrast = true) => {
          await page.waitForFunction(() => document.getAnimations().length === 0);
          const builder = new AxeBuilder({ page }).exclude("[data-slot='breadcrumb-item']");
          if (!contrast) builder.disableRules(["color-contrast"]);
          return (await builder.analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
        };
        await open(page, "axeAdmin", prefix);
        await expect(panel(page)).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
        expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(scheme === "dark");
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        expect(await scan()).toEqual([]);
        await panel(page).locator("[data-slot='refund-reveal']").click();
        await expect(panel(page).locator("[data-slot='refund-revealed']")).toBeVisible();
        expect(await scan()).toEqual([]);
        await panel(page).locator("[data-slot='refund-record']").click();
        await expect(page.locator("[data-slot='record-transfer-dialog']")).toBeVisible();
        expect(await scan(false)).toEqual([]);
        await page.keyboard.press("Escape");

        await asShopper(page, `${prefix}/profile/orders/${ids.axeShopper}`);
        await dialog(page).locator("[data-slot='order-refund-details']").click();
        const form = page.locator("[data-slot='order-refund-form']");
        await expect(form).toBeVisible();
        await form.locator("[data-slot='refund-submit']").click();
        await expect(form.locator("[data-slot='text-field-error']").first()).toBeVisible();
        expect(await scan()).toEqual([]);
      });
    }
  }
}
