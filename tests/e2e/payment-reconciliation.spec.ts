import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { openSignedIn, removeTestAccount } from "./support/profile-session";
import { expect, test } from "./support/test";
import { createOrderFactory } from "../fixtures/order-factory";

// Payment reconciliation through the real server (admin-payment-reconciliation spec; matrix P1 to P12): the queue
// with its needs-review split and the collapsed low-risk group, filters and search in the URL, the case Sheet and
// its deep link, a late top-up credited with a different amount, an order's money returned after the shopper adds
// return details (revealed once, audited), a case on a live order, the bulk close, a view-only admin, the links from
// Wallets and the order, and axe for the page, the Sheet and the bulk dialog in both locales, both colour schemes
// and two screen sizes. Fixtures go through the superuser connection; every case belongs to one test shopper, whose
// phone number filters the queue to this run's own rows.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial", timeout: 60_000 });

const SHOPPER = "+989125550323";
const IBAN = "IR062960000000100324200001";
const HOLDER = "Sara Rad Holder";
let admin: AdminAccount;
let viewer: AdminAccount;
let pool: pg.Pool;
let buyer: string;
const created = { orders: [] as string[], intents: [] as string[], cases: [] as string[] };
const cases: Record<string, string> = {};
const orders: Record<string, { id: string; number: number; total: number }> = {};

const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];
const audits = (action: string, entity?: string) => q("SELECT change_summary, reason FROM admin_audit_events WHERE action = $1 AND ($2::text IS NULL OR entity_id = $2)", [action, entity ?? null]);
const caseRow = async (key: string) => (await q("SELECT status, resolution, confirmed_amount_toman::int AS confirmed, amount_mismatch_reason, external_reference, refund_destination_id, return_details_requested_at FROM payment_reconciliation_cases WHERE id = $1", [cases[key]]))[0]!;

test.beforeAll(async () => {
  if (!process.env.DATABASE_ADMIN_URL) throw new Error("DATABASE_ADMIN_URL is needed to write payment fixtures");
  admin = await createAdminAccount("+989125550321");
  viewer = await createAdminAccount("+989125550322", { permissions: ["view-payment-reconciliation"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_ADMIN_URL.replace(/\/[^/]*$/, `/${new URL(process.env.DATABASE_URL!).pathname.slice(1)}`) });
  await q("DELETE FROM users WHERE phone_e164 = $1", [SHOPPER]).catch(() => undefined);
  buyer = (await q("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name) VALUES ($1, now(), 'Sara', 'Rad') RETURNING id", [SHOPPER]))[0]!.id as string;

  const f = createOrderFactory(q as never);
  const topup = async (key: string, reason: string, amount = 500_000) => {
    const intent = (await q("INSERT INTO payment_intents (kind, user_id, amount_toman, locale, status, deadline_at, redirect_count) VALUES ('wallet_topup',$1,$2,'fa','expired', now() - interval '2 hours', 1) RETURNING id", [buyer, amount]))[0]!.id as string;
    created.intents.push(intent);
    const attempt = await f.attempt({ intentId: intent, amountToman: amount, status: "unknown" });
    cases[key] = await f.reconciliationCase({ intentId: intent, attemptId: attempt, amountToman: amount, kind: "wallet_topup", reason: reason as never });
    created.cases.push(cases[key]!);
  };
  const orderCase = async (key: string, reason: string, state: "expired" | "pending_payment" = "expired") => {
    const order = await f.order({ userId: buyer, state });
    created.orders.push(order.id);
    await q("UPDATE orders SET purchaser_given_name = 'Sara', purchaser_family_name = 'Rad', purchaser_phone_snapshot = $2 WHERE id = $1", [order.id, SHOPPER]);
    orders[key] = { id: order.id, number: order.orderNumber, total: order.payableTotalToman };
    const intent = await f.orderIntent({ orderId: order.id, status: state === "pending_payment" ? "open" : "expired" });
    created.intents.push(intent);
    const attempt = await f.attempt({ intentId: intent, amountToman: order.payableTotalToman, status: state === "pending_payment" ? "redirected" : "superseded" });
    cases[key] = await f.reconciliationCase({ intentId: intent, attemptId: attempt, amountToman: order.payableTotalToman, kind: "order", reason: reason as never });
    created.cases.push(cases[key]!);
  };
  await topup("credit", "unknown");
  await topup("noMoney", "late_success", 250_000);
  await topup("axe", "amount_mismatch", 300_000);
  await orderCase("return", "late_success");
  await orderCase("live", "superseded_success", "pending_payment");
  await topup("lowA", "no_callback", 120_000);
  await orderCase("lowB", "superseded_success");
});

test.afterAll(async () => {
  const { orders: orderIds, intents, cases: caseIds } = created;
  await q("DELETE FROM notification_outbox WHERE source_entity_id = ANY($1::text[])", [orderIds]).catch(() => undefined);
  await q("DELETE FROM notifications WHERE source_entity_id = ANY($1::text[])", [[...orderIds, ...caseIds]]).catch(() => undefined);
  const tables = ["payment_reconciliation_cases", "payment_attempts", "payment_intents", "wallet_ledger_entries", "refund_destinations", "order_state_history", "order_items", "orders"];
  for (const table of tables) await q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`).catch(() => undefined);
  await q("DELETE FROM payment_reconciliation_cases WHERE id = ANY($1)", [caseIds]).catch(() => undefined);
  await q("DELETE FROM wallet_ledger_entries WHERE payment_intent_id = ANY($1)", [intents]).catch(() => undefined);
  await q("DELETE FROM payment_attempts WHERE intent_id = ANY($1)", [intents]).catch(() => undefined);
  await q("DELETE FROM payment_intents WHERE id = ANY($1)", [intents]).catch(() => undefined);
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
  await viewer?.cleanup();
});

const sheet = (page: Page) => page.locator("[data-slot='case-sheet']");
const caseButton = (page: Page, key: string) => page.locator(`[data-case-open="${cases[key]}"]`);
const queue = (page: Page, prefix = "/en", extra = "") => gotoHydrated(page, `${prefix}/admin/payment-reconciliation?q=${encodeURIComponent(SHOPPER)}${extra}`);
const openCase = (page: Page, key: string, prefix = "/en") => gotoHydrated(page, `${prefix}/admin/payment-reconciliation?case=${cases[key]}`);
async function asShopper(page: Page, path: string) {
  for (const table of ["otp_send_events", "otp_challenges"]) await q(`DELETE FROM ${table} WHERE phone_e164 = $1`, [SHOPPER]);
  await openSignedIn(page, SHOPPER, path);
}
const toast = (page: Page, text: string) => expect(page.locator("[data-sonner-toast]", { hasText: text }).first()).toBeVisible();

test("the Open tab's Previous/Next bar is joined to the last table on screen, collapsed or expanded", async ({ page }) => {
  await admin.signIn(page);
  await queue(page);
  const bar = page.locator("[data-slot='table-pagination']");
  // Collapsed: it closes the needs-review table's own border.
  await expect(page.locator("[data-slot='needs-review'] .rounded-md.border:has([data-slot='table-pagination']):has(table)")).toHaveCount(1);
  await expect(bar).toHaveCount(1);
  // Expanded: it moves to the low-risk table, still inside that table's border.
  await page.locator("[data-slot='low-risk-toggle']").click();
  await expect(page.locator("[data-slot='low-risk'] .rounded-md.border:has([data-slot='table-pagination']):has(table)")).toHaveCount(1);
  await expect(page.locator("[data-slot='needs-review'] [data-slot='table-pagination']")).toHaveCount(0);
  await expect(bar).toHaveCount(1);
});

test("Open lists the cases that may have kept money first and a collapsed 'Likely returned automatically' group; the badge counts needs-review only (P1)", async ({ page }) => {
  await admin.signIn(page);
  await queue(page);
  const review = page.locator("[data-slot='needs-review']");
  for (const key of ["credit", "noMoney", "axe", "return"]) await expect(review.locator(`[data-case-open="${cases[key]}"]`)).toBeVisible();
  // The live order's case is a low-risk type, so it sits in the group, which starts collapsed.
  const toggle = page.locator("[data-slot='low-risk-toggle']");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(caseButton(page, "lowA")).toHaveCount(0);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  for (const key of ["lowA", "lowB", "live"]) await expect(page.locator("[data-slot='low-risk']").locator(`[data-case-open="${cases[key]}"]`)).toBeVisible();
  await expect(review.locator(`[data-case-open="${cases.lowA}"]`)).toHaveCount(0);
  // Needs-review count: the tab label and the menu badge agree with the database.
  const expected = Number((await q("SELECT count(*) AS n FROM payment_reconciliation_cases WHERE status = 'open' AND reason IN ('unknown','late_success','amount_mismatch','duplicate_success')"))[0]!.n);
  await expect(page.getByRole("tab", { name: new RegExp(`^Open \\(${expected}\\)$`) })).toBeVisible();
  await expect(page.locator("li:has(a[href$='/admin/payment-reconciliation']) [data-slot='admin-nav-count']")).toContainText(String(expected));
});

test("filters and search live in the URL, and an empty result offers Clear (P2)", async ({ page }) => {
  await admin.signIn(page);
  await queue(page);
  await page.locator("[data-slot='filter-type']").click();
  await page.getByRole("option", { name: "Result unknown" }).click();
  await expect(page).toHaveURL(/type=unknown/);
  await expect(caseButton(page, "credit")).toBeVisible();
  await expect(caseButton(page, "noMoney")).toHaveCount(0);
  await page.locator("[data-slot='filter-type']").click();
  await page.getByRole("option", { name: "All case types" }).click();
  await page.locator("[data-slot='filter-subject']").click();
  await page.getByRole("option", { name: "Orders" }).click();
  await expect(page).toHaveURL(/subject=order/);
  await expect(caseButton(page, "return")).toBeVisible();
  await expect(caseButton(page, "credit")).toHaveCount(0);
  // The order number finds the order's cases exactly.
  const search = page.getByRole("searchbox", { name: "Search payment cases" });
  await search.fill(String(orders.return!.number));
  await expect(page).toHaveURL(new RegExp(`q=${orders.return!.number}`));
  await expect(caseButton(page, "return")).toBeVisible();
  await expect(page.locator("[data-slot='needs-review'] [data-case-open]")).toHaveCount(1);
  // Text that is nothing at all.
  await search.fill("nothing like this");
  await expect(page.getByText("No cases match")).toBeVisible();
  await page.locator("[data-slot='needs-review']").getByRole("button", { name: "Clear filters" }).click();
  await expect(page).not.toHaveURL(/q=|subject=|type=/);
});

test("the Sheet opens from a row and from ?case=, explains the case, and an unknown id says it doesn't exist @cross-browser", async ({ page }) => {
  await admin.signIn(page);
  await queue(page);
  await caseButton(page, "credit").click();
  await expect(page).toHaveURL(new RegExp(`case=${cases.credit}`));
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).locator("[data-slot='case-explanation']")).toHaveText("We asked Zarinpal to confirm this payment and got no answer. Check the merchant portal: the payment may have been taken.");
  await expect(sheet(page).locator("[data-slot='case-expected']")).toHaveText("500,000 Toman");
  await expect(sheet(page).locator("[data-slot='case-authority']")).toHaveText(/^A[0-9a-f]{32}$/);
  await expect(sheet(page).locator("[data-slot='case-subject']")).toContainText("Top-up");
  await expect(sheet(page).locator("[data-slot='case-subject']")).toContainText("Sara Rad");
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/case=/);
  await expect(caseButton(page, "credit")).toBeFocused();
  await gotoHydrated(page, "/en/admin/payment-reconciliation?case=00000000-0000-4000-8000-000000000000");
  await expect(sheet(page).locator("[data-slot='case-missing']")).toHaveText("This case doesn't exist.");
});

test("a late top-up is credited with a different amount, once, with its mismatch reason (P3)", async ({ page }) => {
  await admin.signIn(page);
  await openCase(page, "credit");
  const form = sheet(page).locator("[data-slot='case-form']");
  await form.getByRole("radio", { name: /Credit wallet/ }).check();
  await expect(form.getByLabel("Confirmed amount (Toman)")).toHaveValue("500000");
  await form.getByLabel("Confirmed amount (Toman)").fill("480000");
  await form.getByLabel("Evidence reference").fill("ZP-TXN-90210");
  await form.getByLabel("Internal reason").fill("Portal shows 480,000 received");
  await form.locator("[data-slot='case-submit']").click();
  await expect(form.getByText("Required.").first()).toBeVisible();
  expect((await q("SELECT 1 FROM wallet_ledger_entries WHERE payment_intent_id = (SELECT payment_intent_id FROM payment_reconciliation_cases WHERE id = $1)", [cases.credit]))).toHaveLength(0);
  await form.getByLabel("Why does the amount differ?").fill("The bank deducted a fee");
  await form.locator("[data-slot='case-submit']").click();
  const confirm = page.locator("[data-slot='case-credit-confirm']");
  await expect(confirm).toContainText("Credit 480,000 Toman to Sara Rad's wallet.");
  await confirm.getByRole("button", { name: "Credit wallet" }).click();
  await toast(page, "Case resolved.");
  await expect(sheet(page).locator("[data-slot='case-recorded']")).toContainText("Wallet credited");
  await expect(sheet(page).locator("[data-slot='case-recorded']")).toContainText("480,000 Toman");
  const entries = await q("SELECT type, amount_toman::int AS amount, idempotency_key FROM wallet_ledger_entries WHERE payment_intent_id = (SELECT payment_intent_id FROM payment_reconciliation_cases WHERE id = $1)", [cases.credit]);
  expect(entries).toEqual([{ type: "late_topup_credit", amount: 480_000, idempotency_key: `reconciliation:${cases.credit}` }]);
  expect(await caseRow("credit")).toMatchObject({ status: "resolved", resolution: "wallet_credit", confirmed: 480_000, amount_mismatch_reason: "The bank deducted a fee" });
  const [event] = await audits("reconciliation.resolve", cases.credit);
  expect(event).toMatchObject({ reason: "Portal shows 480,000 received", change_summary: { resolution: "wallet_credit", expectedAmountToman: 500_000, confirmedAmountToman: 480_000, evidenceReference: "ZP-TXN-90210" } });
  // A repeat from the API answers 409 and posts nothing more.
  const again = await page.evaluate(async (id) => {
    const res = await fetch(`/api/v1/admin/reconciliation-cases/${id}/resolve`, { method: "POST", headers: { "content-type": "application/json", origin: location.origin }, body: JSON.stringify({ resolution: "wallet_credit", evidenceReference: "x", reason: "again please", confirmedAmountToman: 480000, amountMismatchReason: "again" }) });
    return { status: res.status, body: await res.json() };
  }, cases.credit);
  expect(again.status).toBe(409);
  expect(again.body.data.code).toBe("case_already_resolved");
  expect(entries).toHaveLength(1);
  // Resolved cases move to the Resolved tab.
  await gotoHydrated(page, `/en/admin/payment-reconciliation?tab=resolved&q=${encodeURIComponent(SHOPPER)}`);
  await expect(caseButton(page, "credit")).toBeVisible();
  await expect(page.getByRole("row", { name: /Wallet credited/ })).toBeVisible();
});

test("'No money received' closes a top-up without moving money, and the shopper's Under review row is gone (P5)", async ({ page }) => {
  await admin.signIn(page);
  await openCase(page, "noMoney");
  const form = sheet(page).locator("[data-slot='case-form']");
  await form.getByRole("radio", { name: /No money received/ }).check();
  await expect(form.getByLabel("Confirmed amount (Toman)")).toHaveCount(0);
  await form.getByLabel("Evidence reference").fill("ZP-PORTAL-EMPTY");
  await form.getByLabel("Internal reason").fill("Nothing in the portal for that time");
  await form.locator("[data-slot='case-submit']").click();
  await toast(page, "Case resolved.");
  await expect(sheet(page).locator("[data-slot='case-recorded']")).toContainText("No money received");
  expect(await caseRow("noMoney")).toMatchObject({ status: "resolved", resolution: "no_funds_received", confirmed: null });
  expect(await q("SELECT 1 FROM wallet_ledger_entries WHERE payment_intent_id = (SELECT payment_intent_id FROM payment_reconciliation_cases WHERE id = $1)", [cases.noMoney])).toHaveLength(0);
});

test("an order's money is returned after the shopper adds return details; the admin reveals them once, audited (P4, P9)", async ({ page }) => {
  await admin.signIn(page);
  await openCase(page, "return");
  const form = sheet(page).locator("[data-slot='case-form']");
  await expect(form.getByRole("radio", { name: /Return to customer/ })).toBeDisabled();
  await form.locator("[data-slot='case-ask-details']").click();
  await toast(page, "We asked Sara Rad for their return details.");
  await expect(form.locator("[data-slot='case-details-waiting']")).toBeVisible();
  expect((await caseRow("return")).return_details_requested_at).not.toBeNull();
  expect((await q("SELECT event_key FROM notification_outbox WHERE source_entity_id = $1", [orders.return!.id])).map((r) => r.event_key)).toEqual(["order.refund_details_needed"]);
  expect((await audits("reconciliation.request_return_details", cases.return))).toHaveLength(1);

  // The shopper sees it in the ended order's dialog and adds an IBAN.
  await asShopper(page, `/en/profile/orders/${orders.return!.id}`);
  const dialog = page.locator("[data-slot='responsive-dialog']");
  await expect(dialog.locator("[data-slot='order-return-note']")).toContainText(`The shop confirmed your bank payment of ${orders.return!.total.toLocaleString("en-US")} Toman for this order and will return it.`);
  await dialog.getByRole("button", { name: "Add return details" }).click();
  const shopperForm = page.locator("[data-slot='order-refund-form']");
  await expect(shopperForm.getByRole("heading", { name: "Add return details" })).toBeVisible();
  await shopperForm.getByText("IBAN (Sheba)").click();
  await shopperForm.getByLabel("IBAN number").fill(IBAN);
  await shopperForm.getByLabel("Account holder name").fill(HOLDER);
  await shopperForm.getByRole("button", { name: "Save return details" }).click();
  await expect(dialog.locator("[data-slot='order-return-note']")).toContainText("IBAN added on");
  expect((await caseRow("return")).refund_destination_id).not.toBeNull();
  expect(await q("SELECT 1 FROM notifications WHERE type = 'refund.details_added' AND source_entity_id = $1", [cases.return])).toHaveLength(1);

  // The admin reveals the destination (audited, never the value) and records the return.
  await admin.signIn(page);
  await openCase(page, "return");
  const caseForm = sheet(page).locator("[data-slot='case-form']");
  await expect(caseForm.locator("[data-slot='case-destination-line']")).toContainText("IBAN added on");
  await caseForm.locator("[data-slot='case-reveal']").click();
  await expect(caseForm.locator("[data-slot='case-revealed-value']")).toHaveText(IBAN);
  await expect(caseForm.locator("[data-slot='case-revealed-holder']")).toHaveText(HOLDER);
  const reveals = await audits("refund_destination.reveal");
  expect(JSON.stringify(reveals)).not.toContain(IBAN);
  await caseForm.getByRole("radio", { name: /Return to customer/ }).check();
  await expect(caseForm.getByLabel("Confirmed amount (Toman)")).toHaveValue(String(orders.return!.total));
  await caseForm.getByLabel("Bank transfer reference").fill("BANK-RET-77");
  await caseForm.getByLabel("Evidence reference").fill("ZP-TXN-RET");
  await caseForm.getByLabel("Internal reason").fill("Gateway kept the money after the order ended");
  await caseForm.locator("[data-slot='case-submit']").click();
  await toast(page, "Case resolved.");
  await expect(sheet(page).locator("[data-slot='case-recorded']")).toContainText("Returned to customer");
  await expect(sheet(page).locator("[data-slot='case-recorded']")).toContainText("BANK-RET-77");
  expect(await caseRow("return")).toMatchObject({ status: "resolved", resolution: "manual_return", confirmed: orders.return!.total, external_reference: "BANK-RET-77" });
  expect((await q("SELECT state FROM orders WHERE id = $1", [orders.return!.id]))[0]!.state).toBe("expired");
  expect((await q("SELECT event_key FROM notification_outbox WHERE source_entity_id = $1 ORDER BY created_at", [orders.return!.id])).map((r) => r.event_key)).toEqual(["order.refund_details_needed", "order.refund_completed"]);
  const [event] = await audits("reconciliation.resolve", cases.return);
  expect(JSON.stringify(event)).not.toContain(IBAN);
  expect(JSON.stringify(event)).not.toContain(HOLDER);

  // The shopper's Transactions gain 'Returned by the shop', and the details form is closed.
  await asShopper(page, `/en/profile/orders/${orders.return!.id}`);
  await expect(page.locator("[data-slot='responsive-dialog']")).toContainText("Returned by the shop");
  await expect(page.locator("[data-slot='order-return-note']")).toHaveCount(0);
});

test("a case on a live order waits: the Sheet says so and the API refuses (P6)", async ({ page }) => {
  await admin.signIn(page);
  await openCase(page, "live");
  await expect(sheet(page).locator("[data-slot='case-live']")).toContainText("Wait until this order ends (by");
  await expect(sheet(page).locator("[data-slot='case-form']")).toHaveCount(0);
  const status = await page.evaluate(async (id) => (await fetch(`/api/v1/admin/reconciliation-cases/${id}/resolve`, { method: "POST", headers: { "content-type": "application/json", origin: location.origin }, body: JSON.stringify({ resolution: "no_funds_received", evidenceReference: "x", reason: "too early to tell" }) })).status, cases.live);
  expect(status).toBe(409);
  expect((await caseRow("live")).status).toBe("open");
});

test("selected low-risk cases are closed together as 'No money received', one audit event each (P8)", async ({ page }) => {
  await admin.signIn(page);
  await queue(page);
  await page.locator("[data-slot='low-risk-toggle']").click();
  await page.locator(`[data-case-select="${cases.lowA}"]`).check();
  await page.locator(`[data-case-select="${cases.lowB}"]`).check();
  await expect(page.locator("[data-slot='bulk-bar']")).toContainText("2 selected");
  await page.locator("[data-slot='bulk-open']").click();
  const dialog = page.locator("[data-slot='bulk-dialog']");
  await dialog.locator("[data-slot='bulk-submit']").click();
  await expect(dialog.getByText("Required.").first()).toBeVisible();
  await dialog.getByLabel("Evidence reference").fill("ZP-PORTAL-LIST");
  await dialog.getByLabel("Internal reason").fill("Nothing captured for these in the portal");
  await dialog.locator("[data-slot='bulk-submit']").click();
  await toast(page, "2 cases closed.");
  await expect(caseButton(page, "lowA")).toHaveCount(0);
  await expect(caseButton(page, "lowB")).toHaveCount(0);
  expect(await caseRow("lowA")).toMatchObject({ status: "resolved", resolution: "no_funds_received" });
  expect(await caseRow("lowB")).toMatchObject({ status: "resolved", resolution: "no_funds_received" });
  expect(await audits("reconciliation.resolve", cases.lowA)).toHaveLength(1);
  expect(await audits("reconciliation.resolve", cases.lowB)).toHaveLength(1);
  // A needs-review case is refused by the API, and the batch names it.
  const refused = await page.evaluate(async (ids) => {
    const res = await fetch("/api/v1/admin/reconciliation-cases/bulk-no-funds", { method: "POST", headers: { "content-type": "application/json", origin: location.origin }, body: JSON.stringify({ caseIds: ids, evidenceReference: "x", reason: "should not work" }) });
    return { status: res.status, body: await res.json() };
  }, [cases.axe]);
  expect(refused.status).toBe(422);
  expect(refused.body.data).toMatchObject({ code: "case_not_low_risk", caseId: cases.axe });
});

test("an admin who may only view sees the case but no form, and no bulk checkboxes (P10 permissions)", async ({ page }) => {
  await viewer.signIn(page);
  await openCase(page, "axe");
  await expect(sheet(page).locator("[data-slot='case-view-only']")).toHaveText("You can see this case but not resolve it.");
  await expect(sheet(page).locator("[data-slot='case-form']")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await queue(page);
  await expect(caseButton(page, "axe")).toBeVisible();
  await expect(page.locator("[data-slot='case-select-all']")).toHaveCount(0);
});

test("the Wallets page and the order page link straight to the case", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/wallets/${buyer}`);
  await expect(page.locator(`a[href$="/admin/payment-reconciliation?case=${cases.axe}"]`)).toBeVisible();
  await page.locator(`a[href$="/admin/payment-reconciliation?case=${cases.axe}"]`).click();
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).locator("[data-slot='case-details']")).toHaveAttribute("data-status", "open");
  await gotoHydrated(page, `/en/admin/orders/${orders.return!.id}`);
  const panel = page.locator("[data-slot='reconciliation-panel']");
  await expect(panel).toContainText("Payment reconciliation");
  await panel.locator("[data-slot='reconciliation-link']").click();
  await expect(page).toHaveURL(new RegExp(`case=${cases.return}`));
  await expect(sheet(page).locator("[data-slot='case-details']")).toBeVisible();
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the queue, the bulk dialog and the case Sheet pass axe, in the right direction`, async ({ page }) => {
        test.setTimeout(120_000);
        // The queue needs two open low-risk cases to select; these are seeded here and removed with the rest.
        await q("UPDATE payment_reconciliation_cases SET status = 'open', resolution = NULL, resolved_by = NULL, resolved_at = NULL, evidence_reference = NULL, resolution_reason = NULL WHERE id = ANY($1)", [[cases.lowA, cases.lowB]]).catch(() => undefined);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await admin.signIn(page);
        const prefix = locale === "en" ? "/en" : "";
        await queue(page, prefix);
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
        expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(scheme === "dark");
        await expect(caseButton(page, "axe")).toBeVisible();
        await page.locator("[data-slot='low-risk-toggle']").click();
        await page.locator(`[data-case-select="${cases.lowA}"]`).check();
        await expect(page.locator("[data-slot='bulk-bar']")).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        await page.waitForFunction(() => document.getAnimations().length === 0);
        const scan = async () => (await new AxeBuilder({ page }).exclude("[data-slot='breadcrumb-item']").analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
        expect(await scan()).toEqual([]);
        await page.locator("[data-slot='bulk-open']").click();
        await expect(page.locator("[data-slot='bulk-dialog']")).toBeVisible();
        await page.waitForFunction(() => document.getAnimations().length === 0);
        expect(await scan()).toEqual([]);
        await page.keyboard.press("Escape");
        await openCase(page, "axe", prefix);
        const form = sheet(page).locator("[data-slot='case-form']");
        await expect(form).toBeVisible();
        await form.locator("input[data-resolution='wallet_credit']").check();
        await form.locator("#case-amount").fill("1");
        await expect(form.locator("#case-mismatch")).toBeVisible();
        await page.waitForFunction(() => document.getAnimations().length === 0);
        expect(await scan()).toEqual([]);
      });
    }
  }
}
