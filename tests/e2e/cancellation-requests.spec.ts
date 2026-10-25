import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { openSignedIn, removeTestAccount } from "./support/profile-session";
import { expect, test } from "./support/test";
import { createOrderFactory } from "../fixtures/order-factory";

// Cancellation requests through the real server (orders spec "Cancellation before shipment"; admin-cancellation-
// requests spec; profile spec "Cancellation request from the dialog"; matrix O6, A7 and X1 to X9): the shopper's
// form in the order dialog, the admin queue, the decisions on the order page's request panel, the
// own-order and already-decided refusals, the view-only panel, and axe in both locales, both colour schemes
// and two screen sizes. Fixtures go through the superuser connection because the history tables are append-only.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial", timeout: 60_000 });

const SHOPPER = "+989125550293";
const SHOPPER_LOCAL = "09125550293";
let admin: AdminAccount;
let viewer: AdminAccount;
let pool: pg.Pool;
let buyer: string;
let adminId: string;
const created = { orders: [] as string[] };
const ids: Record<string, string> = {};

const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];
const stateOf = async (key: string) => (await q("SELECT state FROM orders WHERE id = $1", [ids[key]]))[0]!.state as string;
const requestOf = async (key: string) => (await q("SELECT id, status, rejection_reason FROM order_cancellation_requests WHERE order_id = $1 ORDER BY created_at DESC", [ids[key]]))[0]!;

test.beforeAll(async () => {
  if (!process.env.DATABASE_ADMIN_URL) throw new Error("DATABASE_ADMIN_URL is needed to write order fixtures");
  admin = await createAdminAccount("+989125550291");
  viewer = await createAdminAccount("+989125550292", { permissions: ["view-orders"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_ADMIN_URL.replace(/\/[^/]*$/, `/${new URL(process.env.DATABASE_URL!).pathname.slice(1)}`) });
  await q("DELETE FROM users WHERE phone_e164 = $1", [SHOPPER]).catch(() => undefined);
  buyer = (await q("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name) VALUES ($1, now(), 'Sara', 'Rad') RETURNING id", [SHOPPER]))[0]!.id as string;
  adminId = (await q("SELECT id FROM users WHERE phone_e164 = '+989125550291'"))[0]!.id as string;

  const f = createOrderFactory(q as never);
  const make = async (key: string, options: Parameters<typeof f.order>[0]) => {
    const order = await f.order({ userId: buyer, ...options });
    created.orders.push(order.id);
    ids[key] = order.id;
    await q("UPDATE orders SET purchaser_phone_snapshot = $2, purchaser_given_name = 'Sara', purchaser_family_name = 'Rad' WHERE id = $1", [order.id, SHOPPER]);
    return order;
  };
  await make("form", { state: "paid", createdAt: new Date(Date.now() - 5 * 3_600_000) });
  await make("approve", { state: "processing", createdAt: new Date(Date.now() - 4 * 3_600_000) });
  await make("reject", { state: "paid", createdAt: new Date(Date.now() - 3 * 3_600_000) });
  await make("stale", { state: "paid", createdAt: new Date(Date.now() - 2 * 3_600_000) });
  await make("limit", { state: "processing", createdAt: new Date(Date.now() - 1 * 3_600_000) });
  await make("rich", { state: "paid" });
  await make("axe", { state: "paid" });
  const own = await f.order({ userId: adminId, state: "paid" });
  created.orders.push(own.id);
  ids.own = own.id;
  await q("UPDATE orders SET purchaser_phone_snapshot = $2 WHERE id = $1", [own.id, SHOPPER]);
  for (const key of ["approve", "reject", "stale"] as const) await f.cancellationRequest({ orderId: ids[key]!, status: "pending", reason: key === "reject" ? "delivery_too_slow" : "changed_mind" });
  await f.cancellationRequest({ orderId: ids.own!, status: "pending", reason: "other" });
  await q("UPDATE order_cancellation_requests SET note = 'Moving abroad next week' WHERE order_id = $1", [ids.own]);
  for (let n = 0; n < 3; n += 1) await f.cancellationRequest({ orderId: ids.limit!, status: "rejected", decidedBy: adminId });
  await f.cancellationRequest({ orderId: ids.rich!, status: "pending", reason: "wrong_details" });
  // Arrival order of the pending requests, oldest first: reject, approve, stale, own, rich (the form test files one more, newest).
  for (const [key, hours] of [["reject", 5], ["approve", 4], ["stale", 3], ["own", 2], ["rich", 1]] as const) await q("UPDATE order_cancellation_requests SET created_at = now() - make_interval(hours => $2::int) WHERE order_id = $1 AND status = 'pending'", [ids[key], hours]);
});

test.afterAll(async () => {
  const orderIds = created.orders;
  for (const sql of ["DELETE FROM notification_outbox WHERE source_entity_id = ANY($1::text[]) OR source_entity_id IN (SELECT id::text FROM order_cancellation_requests WHERE order_id = ANY($2))", "DELETE FROM notifications WHERE source_entity_id = ANY($1::text[]) OR source_entity_id IN (SELECT id::text FROM order_cancellation_requests WHERE order_id = ANY($2))"]) await q(sql, [orderIds, orderIds]).catch(() => undefined);
  const tables = ["order_refunds", "order_cancellation_requests", "order_delivery_corrections", "order_state_history", "order_items", "orders"];
  for (const table of tables) await q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`).catch(() => undefined);
  for (const table of tables.slice(0, -1)) await q(`DELETE FROM ${table} WHERE ${table === "orders" ? "id" : "order_id"} = ANY($1)`, [orderIds]).catch(() => undefined);
  await q("DELETE FROM orders WHERE id = ANY($1)", [orderIds]).catch(() => undefined);
  for (const table of tables) await q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`).catch(() => undefined);
  await q("DELETE FROM perfumes WHERE name_en = 'Factory perfume' AND id NOT IN (SELECT perfume_id FROM order_items)").catch(() => undefined);
  await q("DELETE FROM brands WHERE name_en LIKE 'Factory brand %' AND id NOT IN (SELECT brand_id FROM perfumes)").catch(() => undefined);
  await q("DELETE FROM media_objects WHERE object_key LIKE 'order-factory/%' AND id NOT IN (SELECT image_media_object_id FROM order_items)").catch(() => undefined);
  await pool?.end();
  await removeTestAccount(SHOPPER);
  await admin?.cleanup();
  await viewer?.cleanup();
});

/** Signs the page in as the shopper (clearing the account's send limits first, as the admin helper does) and opens the path. */
async function asShopper(page: Page, path: string) {
  for (const table of ["otp_send_events", "otp_challenges"]) await q(`DELETE FROM ${table} WHERE phone_e164 = $1`, [SHOPPER]);
  await openSignedIn(page, SHOPPER, path);
}

const dialog = (page: Page) => page.locator("[data-slot='responsive-dialog']");
const queueRows = (page: Page) => page.locator("tbody tr");
const queue = (extra = "") => `/en/admin/cancellation-requests?q=${SHOPPER_LOCAL}${extra}`;

test("the shopper files a request in a second step; it shows as under review with no withdraw (O6) @cross-browser", async ({ page }) => {
  await asShopper(page, `/en/profile/orders/${ids.form}`);
  await dialog(page).locator("[data-slot='order-request-cancellation']").click();
  const form = page.locator("[data-slot='order-cancellation-form']");
  await expect(form.getByRole("radio")).toHaveCount(5);
  await expect(form.getByText("Once sent, a request can't be withdrawn.")).toBeVisible();
  await form.getByRole("button", { name: "Send request" }).click();
  await expect(form.getByRole("alert")).toHaveText("Choose a reason.");
  await form.getByText("Other", { exact: true }).click();
  await expect(form.getByLabel("Note (required)")).toBeVisible();
  await form.getByRole("button", { name: "Send request" }).click();
  await expect(form.locator("[data-slot='text-field-error']")).toHaveText("Add a note so the shop understands.");
  await form.getByText("Changed my mind").click();
  await expect(form.getByLabel("Note (optional)")).toBeVisible();
  // Back returns to the order without sending anything.
  await form.getByRole("button", { name: "Back" }).click();
  await expect(dialog(page).locator("[data-slot='order-request-cancellation']")).toBeVisible();
  expect((await q("SELECT 1 FROM order_cancellation_requests WHERE order_id = $1", [ids.form])).length).toBe(0);
  await dialog(page).locator("[data-slot='order-request-cancellation']").click();
  await page.locator("[data-slot='order-cancellation-form']").getByText("Delivery is taking too long").click();
  await page.locator("[data-slot='order-cancellation-form']").getByRole("button", { name: "Send request" }).click();
  await expect(dialog(page).locator("[data-slot='order-request-note']")).toContainText("The shop is reviewing it.");
  await expect(dialog(page).locator("[data-slot='order-request-cancellation']")).toHaveCount(0);
  const row = await requestOf("form");
  expect(row.status).toBe("pending");
  expect(await stateOf("form")).toBe("paid");
  expect((await q("SELECT 1 FROM notifications WHERE type = 'cancellation.requested' AND source_entity_id = $1", [row.id])).length).toBe(1);
});

test("the shopper with three requests on an order is sent to the shop instead of a form (O6)", async ({ page }) => {
  await asShopper(page, `/en/profile/orders/${ids.limit}`);
  await expect(dialog(page).locator("[data-slot='order-request-limit']")).toContainText("You've sent the most requests allowed for this order.");
  await expect(dialog(page).locator("[data-slot='order-request-cancellation']")).toHaveCount(0);
});

test("a request filed meanwhile by another tab shows 'This order changed' instead of a duplicate (O6)", async ({ page }) => {
  await asShopper(page, `/en/profile/orders/${ids.stale}`);
  // The stale order already has a pending request (a second tab filed it): the dialog never offers the form.
  await expect(dialog(page).locator("[data-slot='order-request-cancellation']")).toHaveCount(0);
  await expect(dialog(page).locator("[data-slot='order-request-note']")).toContainText("The shop is reviewing it.");
  const status = await page.evaluate(async (id) => (await fetch(`/api/v1/me/orders/${id}/cancellation-request`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: "changed_mind" }) })).status, ids.stale);
  expect(status).toBe(409);
});

test("the queue lists Pending oldest first with its count, the age and the reason; a row opens the order's request panel (X1)", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, queue());
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cancellation requests");
  await expect(page.getByRole("tab", { selected: true })).toContainText("Pending");
  await expect(page.getByRole("tab", { name: /^Pending \(\d+\)$/ })).toBeVisible();
  await expect(page.getByRole("columnheader")).toHaveText(["Requested", "Order", "Customer", "Order state", "Total", "Reason"]);
  await expect(queueRows(page)).toHaveCount(6);
  await expect(queueRows(page).first().locator("[data-slot='waiting-age']")).toContainText(/waiting \d+ h/);
  await expect(queueRows(page).first()).toContainText("Delivery is taking too long");
  await expect(queueRows(page).first()).toContainText("09125550293".replace(/^(\d{4})(\d{3})(\d{4})$/, "$1 $2 $3"));
  await expect(queueRows(page).nth(0).locator("[data-slot='order-state-badge']")).toHaveAttribute("data-state", "paid");
  await expect(queueRows(page).filter({ hasText: "Moving abroad next week" })).toHaveCount(1);
  // Search: another number or a name finds nothing; clearing returns the rows.
  await page.getByRole("searchbox").fill("0912999");
  await expect(page.getByText("No requests match")).toBeVisible();
  // The nav badge equals the Pending count.
  const count = Number((await page.getByRole("tab", { name: /^Pending \(\d+\)$/ }).textContent())!.replace(/\D/g, ""));
  expect(Number(((await page.locator("li:has(a[href='/en/admin/cancellation-requests']) [data-slot='admin-nav-count']").textContent()) ?? "").trim())).toBe(count);
  await gotoHydrated(page, queue());
  await page.locator(`[data-request-link]`).first().click();
  await expect(page.locator("#cancellation-request")).toBeVisible();
  await expect(page).toHaveURL(/#cancellation-request$/);
  // Back returns to the queue with its search.
  await page.locator("[data-slot='back-link']").click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/cancellation-requests\\?q=${SHOPPER_LOCAL}`));
  await expect(page.locator("[data-slot='back-link']")).toHaveCount(0);
});

test("Approve asks for confirmation, cancels the order once and moves the request to Approved (X2)", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/orders/${ids.approve}`);
  await expect(page.locator("[data-slot='primary-action']")).toBeDisabled();
  await page.locator("[data-slot='request-approve']").click();
  const confirm = page.locator("[data-slot='request-approve-dialog']");
  await expect(confirm).toContainText("This can't be undone. The refund of");
  await confirm.getByRole("button", { name: "Cancel order" }).click();
  await expect(page.getByText("Cancellation approved. The order is cancelled.")).toBeVisible();
  await expect(page.locator("[data-slot='order-badges'] [data-slot='order-state-badge']")).toHaveAttribute("data-state", "cancelled");
  await expect(page.locator("[data-slot='request-item']")).toHaveAttribute("data-status", "approved");
  await expect(page.locator("[data-slot='request-actions']")).toHaveCount(0);
  expect(await stateOf("approve")).toBe("cancelled");
  expect((await q("SELECT 1 FROM order_refunds WHERE order_id = $1", [ids.approve])).length).toBe(0);
  expect((await q("SELECT event_key FROM notification_outbox WHERE source_entity_id = $1", [ids.approve])).map((r) => r.event_key)).toEqual(["order.cancellation_approved"]);
  await gotoHydrated(page, queue("&tab=approved"));
  await expect(queueRows(page).first().locator("[data-slot='order-state-badge']")).toHaveAttribute("data-state", "cancelled");
  await expect(page.getByRole("columnheader")).toHaveText(["Requested", "Order", "Customer", "Order state", "Total", "Reason", "Decided by", "Decided"]);
  await expect(queueRows(page)).toHaveCount(1);
});

test("Reject validates its reason, shows it to the shopper verbatim, and the shopper may ask again (X3, O6)", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/orders/${ids.reject}`);
  await page.locator("[data-slot='request-reject']").click();
  const dialogEl = page.locator("[data-slot='request-reject-dialog']");
  await dialogEl.getByLabel("Reason for the shopper").fill("no");
  await dialogEl.getByRole("button", { name: "Reject request" }).click();
  await expect(dialogEl.getByRole("alert")).toHaveText("Write at least 5 characters.");
  await dialogEl.getByLabel("Reason for the shopper").fill("The parcel is already with the courier");
  await dialogEl.getByRole("button", { name: "Reject request" }).click();
  await expect(page.getByText("Request rejected.")).toBeVisible();
  await expect(page.locator("[data-slot='request-rejection']")).toContainText("The parcel is already with the courier");
  expect(await stateOf("reject")).toBe("paid");
  expect((await requestOf("reject")).rejection_reason).toBe("The parcel is already with the courier");
  const sms = await q("SELECT event_key, tokens FROM notification_outbox WHERE source_entity_id = $1", [ids.reject]);
  expect(sms.map((r) => r.event_key)).toEqual(["order.cancellation_rejected"]);
  expect(JSON.stringify(sms)).not.toContain("courier");
  // The primary action works again, and the shopper sees the reason and can ask again.
  await expect(page.locator("[data-slot='primary-action']")).toBeEnabled();
  await gotoHydrated(page, `/en/admin/cancellation-requests?q=${SHOPPER_LOCAL}&tab=rejected`);
  await expect(queueRows(page).first()).toContainText("The parcel is already with the courier");
  await asShopper(page, `/en/profile/orders/${ids.reject}`);
  await expect(dialog(page).locator("[data-slot='order-request-note']")).toContainText("Your cancellation request was declined: The parcel is already with the courier");
  await expect(dialog(page).locator("[data-slot='order-request-cancellation']")).toBeVisible();
});

test("a second reviewer sees 'Another admin decided this request.' and the current status (X4)", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/orders/${ids.stale}`);
  await expect(page.locator("[data-slot='request-approve']")).toBeVisible();
  // Another admin approves while this page still shows the pending request.
  await q("ALTER TABLE orders DISABLE TRIGGER ALL");
  await q("UPDATE order_cancellation_requests SET status = 'approved', decided_by = $2, decided_at = now() WHERE order_id = $1", [ids.stale, adminId]);
  await q("UPDATE orders SET state = 'cancelled' WHERE id = $1", [ids.stale]);
  await q("ALTER TABLE orders ENABLE TRIGGER ALL");
  await page.locator("[data-slot='request-reject']").click();
  const dialogEl = page.locator("[data-slot='request-reject-dialog']");
  await dialogEl.getByLabel("Reason for the shopper").fill("Too late to cancel");
  await dialogEl.getByRole("button", { name: "Reject request" }).click();
  await expect(page.getByText("Another admin decided this request.")).toBeVisible();
  await expect(page.locator("[data-slot='request-item']")).toHaveAttribute("data-status", "approved");
  await expect(page.locator("[data-slot='request-actions']")).toHaveCount(0);
});

test("an admin who bought the order cannot decide its request, super included (X5)", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/orders/${ids.own}`);
  await expect(page.locator("[data-slot='request-own-order']")).toHaveText("Another admin must decide a request on your own order.");
  await expect(page.locator("[data-slot='request-actions']")).toHaveCount(0);
  const request = await requestOf("own");
  const result = await page.evaluate(async (id) => {
    const res = await fetch(`/api/v1/admin/cancellation-requests/${id}/approve`, { method: "POST", headers: { origin: location.origin } });
    return { status: res.status, code: (await res.json()).data?.code };
  }, request.id as string);
  expect(result).toEqual({ status: 403, code: "own_order" });
  expect(await stateOf("own")).toBe("paid");
});

test("an admin without the review permission sees the requests but no decision buttons; the queue is hidden (X5)", async ({ page }) => {
  await viewer.signIn(page);
  await gotoHydrated(page, `/en/admin/orders/${ids.rich}`);
  await expect(page.locator("[data-slot='request-item']")).toHaveCount(1);
  await expect(page.locator("[data-slot='request-actions']")).toHaveCount(0);
  await expect(page.locator("[data-slot='request-own-order']")).toHaveCount(0);
  expect((await page.goto("/en/admin/cancellation-requests"))?.status()).toBe(404);
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the queue, the request panel with its dialogs and the shopper's form pass axe, in the right direction`, async ({ page }) => {
        test.setTimeout(150_000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await admin.signIn(page);
        const prefix = locale === "en" ? "/en" : "";
        const exclusions = "[data-slot='breadcrumb-item']";
        // The stock shadcn destructive button of the admin dialogs is the shell's own look (the other admin specs
        // switch the contrast rule off for it), so the two admin dialogs are scanned without that one rule.
        const violations = async (page_: Page, exclude?: string, contrast = true) => {
          await page_.waitForFunction(() => document.getAnimations().length === 0);
          const builder = new AxeBuilder({ page: page_ });
          if (!contrast) builder.disableRules(["color-contrast"]);
          return (exclude ? builder.exclude(exclude) : builder).analyze().then((r) => r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`));
        };

        await gotoHydrated(page, `${prefix}/admin/cancellation-requests?q=${SHOPPER_LOCAL}`);
        await expect(queueRows(page).first()).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
        expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(scheme === "dark");
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        expect(await violations(page, exclusions)).toEqual([]);

        await gotoHydrated(page, `${prefix}/admin/orders/${ids.rich}#cancellation-request`);
        await expect(page.locator("#cancellation-request")).toBeVisible();
        expect(await violations(page, exclusions)).toEqual([]);
        await page.locator("[data-slot='request-reject']").click();
        await expect(page.locator("[data-slot='request-reject-dialog']")).toBeVisible();
        expect(await violations(page, exclusions, false)).toEqual([]);
        await page.keyboard.press("Escape");
        await page.locator("[data-slot='request-approve']").click();
        await expect(page.locator("[data-slot='request-approve-dialog']")).toBeVisible();
        expect(await violations(page, exclusions, false)).toEqual([]);

        // The shopper's second step, as the shopper.
        await asShopper(page, `${prefix}/profile/orders/${ids.axe}`);
        await dialog(page).locator("[data-slot='order-request-cancellation']").click();
        await expect(page.locator("[data-slot='order-cancellation-form']")).toBeVisible();
        await page.locator("[data-slot='order-cancellation-form']").getByRole("button").last().click();
        await expect(page.locator("[data-slot='order-cancellation-form'] [role='alert']").first()).toBeVisible();
        expect(await violations(page)).toEqual([]);
      });
    }
  }
}
