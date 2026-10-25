import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";
import { createOrderFactory } from "../fixtures/order-factory";

// The admin order detail and fulfillment through the real server (admin-orders spec "Order detail layout",
// "Fulfillment actions", "Pre-shipment delivery correction", "Packing slip"; matrix A6 to A14 and A16, the
// guards in the admin guard matrix): sections, the Next step card, the strict path with its dialogs, stale
// actions, tracking edits, delivery corrections, the pending-request block, view-only admins, the price-free
// packing slip, and axe in both locales, both colour schemes and two screen sizes. Fixtures are written and
// removed through the superuser connection (DATABASE_ADMIN_URL) because the history tables are append-only.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `e2edet${Date.now().toString(36)}`;
let admin: AdminAccount;
let viewer: AdminAccount;
let pool: pg.Pool;
const created = { orders: [] as string[], users: [] as string[] };
const ids: Record<string, string> = {};
const numbers: Record<string, number> = {};

const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];

test.beforeAll(async () => {
  if (!process.env.DATABASE_ADMIN_URL) throw new Error("DATABASE_ADMIN_URL is needed to write order fixtures");
  admin = await createAdminAccount("+989125550281");
  viewer = await createAdminAccount("+989125550282", { permissions: ["view-orders"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_ADMIN_URL.replace(/\/[^/]*$/, `/${new URL(process.env.DATABASE_URL!).pathname.slice(1)}`) });
  await q("UPDATE shop_settings SET tracking_url_prefix = 'https://tracking.post.ir/q=' WHERE id = 1");

  const f = createOrderFactory(q as never);
  const buyer = await f.user();
  created.users.push(buyer);
  const make = async (key: string, options: Parameters<typeof f.order>[0]) => {
    const order = await f.order({ userId: buyer, ...options });
    created.orders.push(order.id);
    ids[key] = order.id;
    numbers[key] = order.orderNumber;
    await q("UPDATE orders SET purchaser_given_name = $2, purchaser_family_name = $3 WHERE id = $1", [order.id, TAG, key]);
    return order;
  };
  await make("flow", { state: "paid", lines: [{ quantity: 2, unitPriceToman: 150_000 }, { quantity: 1, unitPriceToman: 90_000 }], recipient: { givenName: "Mina", familyName: "Karimi" } });
  await make("stale", { state: "paid" });
  await make("correct", { state: "paid", recipient: { givenName: "Sara", familyName: "Rad" } });
  const requested = await make("requested", { state: "paid" });
  await f.cancellationRequest({ orderId: requested.id, status: "pending", reason: "changed_mind" });
  const overdue = await make("overdue", { state: "pending_payment", createdAt: new Date(Date.now() - 3 * 3_600_000) });
  const intentId = await f.orderIntent({ orderId: overdue.id });
  await f.attempt({ intentId, status: "failed", sequence: 1 });
  const rich = await make("rich", { state: "processing", lines: [{ quantity: 2, unitPriceToman: 150_000 }, { quantity: 3, unitPriceToman: 90_000, sizeMl: 100 }], recipient: { givenName: "Mina", familyName: "Karimi" } });
  await q("UPDATE orders SET gift_wrap_selected = true, gift_wrap_fee_toman = 30000, payable_total_toman = payable_total_toman + 30000 WHERE id = $1", [rich.id]);
  await q("INSERT INTO order_state_history (order_id, from_state, to_state, actor_type, reason, created_at) VALUES ($1,'pending_payment','paid','system','gateway', now() - interval '2 hours')", [rich.id]);
});

test.afterAll(async () => {
  const orderIds = created.orders;
  for (const sql of [
    "DELETE FROM notification_outbox WHERE source_entity_id = ANY($1::text[])",
    "DELETE FROM notifications WHERE source_entity_id = ANY($1::text[])",
  ]) await q(sql, [orderIds]).catch(() => undefined);
  for (const table of ["payment_attempts", "payment_intents", "order_cancellation_requests", "order_delivery_corrections", "order_state_history", "order_items", "orders"]) {
    await q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`).catch(() => undefined);
  }
  await q("DELETE FROM payment_attempts WHERE intent_id IN (SELECT id FROM payment_intents WHERE order_id = ANY($1))", [orderIds]).catch(() => undefined);
  for (const sql of [
    "DELETE FROM payment_intents WHERE order_id = ANY($1)",
    "DELETE FROM order_cancellation_requests WHERE order_id = ANY($1)",
    "DELETE FROM order_delivery_corrections WHERE order_id = ANY($1)",
    "DELETE FROM order_state_history WHERE order_id = ANY($1)",
    "DELETE FROM order_items WHERE order_id = ANY($1)",
    "DELETE FROM orders WHERE id = ANY($1)",
  ]) await q(sql, [orderIds]).catch(() => undefined);
  for (const table of ["payment_attempts", "payment_intents", "order_cancellation_requests", "order_delivery_corrections", "order_state_history", "order_items", "orders"]) {
    await q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`).catch(() => undefined);
  }
  await q("DELETE FROM users WHERE id = ANY($1)", [created.users]).catch(() => undefined);
  await q("DELETE FROM perfumes WHERE name_en = 'Factory perfume' AND id NOT IN (SELECT perfume_id FROM order_items)").catch(() => undefined);
  await q("DELETE FROM brands WHERE name_en LIKE 'Factory brand %' AND id NOT IN (SELECT brand_id FROM perfumes)").catch(() => undefined);
  await q("DELETE FROM media_objects WHERE object_key LIKE 'order-factory/%' AND id NOT IN (SELECT image_media_object_id FROM order_items)").catch(() => undefined);
  await pool?.end();
  await admin?.cleanup();
  await viewer?.cleanup();
});

const open = async (page: Page, key: string, prefix = "/en") => gotoHydrated(page, `${prefix}/admin/orders/${ids[key]}`);
const badge = (page: Page) => page.locator("[data-slot='order-badges'] [data-slot='order-state-badge']");
const stateOf = async (key: string) => (await q("SELECT state FROM orders WHERE id = $1", [ids[key]]))[0]!.state as string;
const outboxFor = async (key: string) => q("SELECT event_key, tokens FROM notification_outbox WHERE source_entity_id = $1 ORDER BY created_at", [ids[key]]);

test("the page shows the header, Next step and every section of a paid order", async ({ page }) => {
  await admin.signIn(page);
  await open(page, "flow");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Order ${numbers.flow}`);
  await expect(badge(page)).toHaveAttribute("data-state", "paid");
  await expect(page.locator("[data-slot='next-step-line']")).toHaveText("Pack the order and start processing");
  await expect(page.locator("[data-slot='primary-action']")).toHaveText("Start processing");
  for (const name of ["Items", "Delivery", "Summary", "Payment", "Customer", "Tracking", "Timeline"]) await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
  await expect(page.locator("[data-slot='order-line']")).toHaveCount(2);
  await expect(page.locator("[data-slot='active-destination']")).toContainText("Mina Karimi");
  await expect(page.locator("[data-slot='summary-total']")).toContainText("Toman");
  await expect(page.locator("[data-slot='customer-name']")).toContainText(`${TAG} flow`);
  await expect(page.locator("[data-slot='tracking-none']")).toBeVisible();
  await expect(page.locator("[data-slot='payment-none']")).toBeVisible();
  // Secondary actions for a paid order: correct delivery and print; no tracking edit yet.
  await expect(page.locator("[data-slot='correct-delivery']")).toBeVisible();
  await expect(page.locator("[data-slot='edit-tracking']")).toHaveCount(0);
  await expect(page.locator("[data-slot='print-slip']")).toHaveAttribute("href", `/en/admin/orders/${ids.flow}/print`);
});

test("Start processing, Mark shipped with a tracking code and Mark delivered go through the strict path, with SMS and toasts", async ({ page }) => {
  await admin.signIn(page);
  await open(page, "flow");
  await page.locator("[data-slot='primary-action']").click();
  await expect(page.getByText("Order moved to processing")).toBeVisible();
  await expect(badge(page)).toHaveAttribute("data-state", "processing");
  await expect(page.locator("[data-slot='next-step-line']")).toHaveText("Ship the parcel");
  expect(await stateOf("flow")).toBe("processing");

  // Mark shipped: the code is checked inline, Persian digits are normalized.
  await page.locator("[data-slot='primary-action']").click();
  const ship = page.locator("[data-slot='order-ship-dialog']");
  await expect(ship).toBeVisible();
  await ship.getByLabel("Tracking code (optional)").fill("bad code!");
  await ship.getByRole("button", { name: "Mark shipped" }).click();
  await expect(ship.getByRole("alert")).toHaveText("Use 1–50 letters, digits or hyphens.");
  await ship.getByLabel("Tracking code (optional)").fill("۱۲۳-ab");
  await ship.getByRole("button", { name: "Mark shipped" }).click();
  await expect(page.getByText("Order marked shipped")).toBeVisible();
  await expect(badge(page)).toHaveAttribute("data-state", "shipped");
  await expect(page.locator("[data-slot='tracking-code']")).toHaveText("123-ab");
  await expect(page.locator("[data-slot='tracking-link']")).toHaveAttribute("href", "https://tracking.post.ir/q=123-ab");
  await expect(page.locator("[data-slot='next-step-line']")).toHaveText("Waiting for delivery");
  // After shipment the correction is gone and the tracking edit appears.
  await expect(page.locator("[data-slot='correct-delivery']")).toHaveCount(0);
  await expect(page.locator("[data-slot='edit-tracking']")).toBeVisible();

  // Mark delivered asks for a confirmation.
  await page.locator("[data-slot='primary-action']").click();
  await page.locator("[data-slot='order-deliver-dialog']").getByRole("button", { name: "Mark delivered" }).click();
  await expect(page.getByText("Order marked delivered")).toBeVisible();
  await expect(badge(page)).toHaveAttribute("data-state", "delivered");
  await expect(page.locator("[data-slot='next-step-line']")).toHaveText("Nothing left to do");
  await expect(page.locator("[data-slot='primary-action']")).toHaveCount(0);

  expect((await outboxFor("flow")).map((row) => row.event_key)).toEqual(["order.shipped", "order.delivered"]);
  // The timeline lists the moves, newest first, with the admin as the actor.
  const entries = page.locator("[data-slot='timeline'] li");
  await expect(entries.first()).toContainText("Order delivered");
  await expect(page.locator("[data-slot='timeline'] [data-kind='state_changed']").filter({ hasText: "Order shipped" })).toContainText("by Admin");
  const audit = await q("SELECT action FROM admin_audit_events WHERE entity_id = $1 ORDER BY created_at", [ids.flow]);
  expect(audit.map((row) => row.action)).toEqual(["order.start_processing", "order.ship", "order.deliver"]);
});

test("Edit tracking code on a delivered order is audited, shows in the timeline and sends no new SMS", async ({ page }) => {
  await admin.signIn(page);
  await open(page, "flow");
  const before = (await outboxFor("flow")).length;
  await page.locator("[data-slot='edit-tracking']").click();
  const dialog = page.locator("[data-slot='order-edit-dialog']");
  await expect(dialog.getByText("No new text is sent to the shopper.")).toBeVisible();
  await expect(dialog.getByLabel("Tracking code (optional)")).toHaveValue("123-ab");
  await dialog.getByLabel("Tracking code (optional)").fill("NEW-77");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Tracking code saved")).toBeVisible();
  await expect(page.locator("[data-slot='tracking-code']")).toHaveText("NEW-77");
  await expect(page.locator("[data-slot='timeline'] [data-kind='tracking_updated']")).toContainText("Tracking code set to NEW-77");
  expect((await outboxFor("flow")).length).toBe(before);
  expect((await q("SELECT 1 FROM admin_audit_events WHERE entity_id = $1 AND action = 'order.update_tracking'", [ids.flow])).length).toBe(1);
});

test("a stale action shows 'This order changed' and refetches the current status (A8)", async ({ page }) => {
  await admin.signIn(page);
  await open(page, "stale");
  await expect(badge(page)).toHaveAttribute("data-state", "paid");
  // Another admin starts processing while this page still shows Paid.
  await q("UPDATE orders SET state = 'processing' WHERE id = $1", [ids.stale]);
  await page.locator("[data-slot='primary-action']").click();
  await expect(page.getByText("This order changed. Here's its current status.")).toBeVisible();
  await expect(badge(page)).toHaveAttribute("data-state", "processing");
  await expect(page.locator("[data-slot='next-step-line']")).toHaveText("Ship the parcel");
});

test("Correct delivery details validates, saves one correction and shows the history", async ({ page }) => {
  await admin.signIn(page);
  await open(page, "correct");
  await page.locator("[data-slot='correct-delivery']").click();
  const dialog = page.locator("[data-slot='order-correction-dialog']");
  await expect(dialog.getByLabel("Recipient given name")).toHaveValue("Sara");
  await dialog.getByRole("button", { name: "Save correction" }).click();
  await expect(dialog.getByRole("alert").first()).toBeVisible();
  await dialog.getByLabel("Address").fill("New street 5, unit 2");
  await dialog.getByLabel("Reason (internal)").fill("ab");
  await dialog.getByRole("button", { name: "Save correction" }).click();
  await expect(dialog.getByText("Write at least 3 characters.")).toBeVisible();
  await dialog.getByLabel("Reason (internal)").fill("Shopper called about the unit");
  await dialog.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByText("Delivery details updated")).toBeVisible();
  await expect(page.locator("[data-slot='active-destination']")).toContainText("New street 5, unit 2");
  await expect(page.locator("[data-slot='corrected-badge']")).toBeVisible();
  const history = page.locator("[data-slot='delivery-history']");
  await expect(history.locator("[data-slot='correction']")).toHaveCount(1);
  await expect(history.locator("[data-slot='correction']")).toContainText("Reason: Shopper called about the unit");
  await expect(history.locator("[data-slot='original-destination']")).toContainText("Checkout snapshot");
  await expect(page.locator("[data-slot='timeline'] [data-kind='delivery_corrected']")).toContainText("Delivery details corrected");
  expect((await outboxFor("correct")).length).toBe(0);
  const audit = await q("SELECT change_summary, reason FROM admin_audit_events WHERE entity_id = $1 AND action = 'order.correct_delivery'", [ids.correct]);
  expect(audit).toHaveLength(1);
  expect(JSON.stringify(audit[0]!.change_summary)).not.toContain("New street");
});

test("a pending cancellation request disables the primary action and the API refuses it (A7 server side, A14)", async ({ page }) => {
  await admin.signIn(page);
  await open(page, "requested");
  await expect(page.locator("[data-slot='next-step-line']")).toHaveText("A cancellation request is waiting. Decide it first.");
  await expect(page.locator("[data-slot='primary-action']")).toBeDisabled();
  await expect(page.locator("[data-slot='order-badges'] [data-flag='cancellation-requested']")).toBeVisible();
  await page.locator("[data-slot='open-request']").click();
  await expect(page.locator("#cancellation-request")).toBeFocused();
  await expect(page.locator("#cancellation-request")).toContainText("Changed my mind");
  const status = await page.evaluate(async (id) => {
    const origin = location.origin;
    const res = await fetch(`/api/v1/admin/orders/${id}/transitions`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ to: "processing", expectedState: "paid" }) });
    return { status: res.status, code: (await res.json()).data?.code };
  }, ids.requested);
  expect(status).toEqual({ status: 409, code: "cancellation_pending" });
  expect(await stateOf("requested")).toBe("paid");
});

test("an overdue pending order says the deadline passed and offers no action; opening it ran no expiry (A5)", async ({ page }) => {
  await admin.signIn(page);
  await open(page, "overdue");
  await expect(badge(page)).toHaveAttribute("data-state", "pending_payment");
  await expect(page.locator("[data-slot='next-step-line']")).toHaveText("Deadline passed. It expires on the next check.");
  await expect(page.locator("[data-slot='primary-action']")).toHaveCount(0);
  await expect(page.locator("[data-slot='deadline-passed']")).toBeVisible();
  await expect(page.locator("[data-slot='attempt']")).toHaveCount(1);
  expect(await stateOf("overdue")).toBe("pending_payment");
});

test("the gift chip's info button shows the tooltip on keyboard focus and describes the fee", async ({ page }) => {
  await admin.signIn(page);
  await open(page, "rich");
  await expect(page.locator("[data-slot='gift-chip']")).toContainText("Gift wrap");
  await page.locator("[data-slot='gift-info']").focus();
  await expect(page.getByRole("tooltip")).toContainText("Paid gift wrap · 30,000 Toman. No message: gift messages aren't collected in v1.");
  await expect(page.locator("[data-slot='gift-info']")).toHaveAttribute("aria-describedby", "gift-info");
});

test("Back returns to the list with its filters", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/orders?q=${TAG}&tab=all`);
  await page.locator(`[data-order-link="${ids.rich}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/orders/${ids.rich}$`));
  await page.locator("[data-slot='back-link']").click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/orders\\?q=${TAG}&tab=all`));
});

test("an unknown order shows the not-found message and a view-only admin sees only Print and the note (A12)", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/orders/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b");
  await expect(page.locator("[data-slot='order-not-found']")).toContainText("This order doesn't exist");

  await viewer.signIn(page);
  await open(page, "rich");
  await expect(page.locator("[data-slot='print-slip']")).toBeVisible();
  await expect(page.locator("[data-slot='view-only-note']")).toContainText("Manage order fulfillment");
  for (const slot of ["primary-action", "correct-delivery", "edit-tracking"]) await expect(page.locator(`[data-slot='${slot}']`)).toHaveCount(0);
  // No links to the user or wallet without view-users / view-wallets.
  await expect(page.locator("[data-slot='customer-card'] a")).toHaveCount(0);
  const posted = await page.evaluate(async (id) => (await fetch(`/api/v1/admin/orders/${id}/transitions`, { method: "POST", headers: { "content-type": "application/json", origin: location.origin }, body: JSON.stringify({ to: "shipped", expectedState: "processing" }) })).status, ids.rich);
  expect(posted).toBe(403);
  expect(await stateOf("rich")).toBe("processing");
});

test("the packing slip is price-free and carries the gift-wrap mark (A13)", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/orders/${ids.rich}/print`);
  const slip = page.locator("[data-slot='packing-slip']");
  await expect(slip.getByRole("heading", { level: 1 })).toHaveText(`Order ${numbers.rich}`);
  await expect(slip.locator("[data-slot='gift-wrap-mark']")).toContainText("GIFT WRAP");
  await expect(slip.locator("[data-slot='slip-destination']")).toContainText("Mina Karimi");
  await expect(slip.locator("[data-slot='slip-line']")).toHaveCount(2);
  await expect(slip.locator("[data-slot='slip-line']").nth(0)).toContainText("50 ml");
  const text = (await slip.innerText()).toLowerCase();
  expect(text).not.toContain("toman");
  expect(text).not.toMatch(/\d{2,3},\d{3}/);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("[data-slot='slip-toolbar']")).toBeHidden();
  // A view-only admin may print too; an order that is not paid yet still prints (view-orders only).
  await viewer.signIn(page);
  await gotoHydrated(page, `/en/admin/orders/${ids.rich}/print`);
  await expect(page.locator("[data-slot='gift-wrap-mark']")).toBeVisible();
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the detail page, a dialog and the packing slip pass axe, in the right direction`, async ({ page }) => {
        test.setTimeout(120_000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await admin.signIn(page);
        const prefix = locale === "en" ? "/en" : "";
        await gotoHydrated(page, `${prefix}/admin/orders/${ids.rich}`);
        await expect(page.locator("[data-slot='timeline']")).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
        expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(scheme === "dark");
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        await page.waitForFunction(() => document.getAnimations().length === 0);
        // The breadcrumb's contrast is the admin shell's own (the other admin specs switch the rule off).
        const exclusions = "[data-slot='breadcrumb-item']";
        let results = await new AxeBuilder({ page }).exclude(exclusions).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);

        await page.locator("[data-slot='correct-delivery']").click();
        await expect(page.locator("[data-slot='order-correction-dialog']")).toBeVisible();
        await page.waitForFunction(() => document.getAnimations().length === 0);
        results = await new AxeBuilder({ page }).exclude(exclusions).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
        await page.keyboard.press("Escape");

        await gotoHydrated(page, `${prefix}/admin/orders/${ids.rich}/print`);
        await expect(page.locator("[data-slot='gift-wrap-mark']")).toBeVisible();
        await page.waitForFunction(() => document.getAnimations().length === 0);
        results = await new AxeBuilder({ page }).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
      });
    }
  }
}
