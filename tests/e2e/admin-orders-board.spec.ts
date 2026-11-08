import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Locator, Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";
import { createOrderFactory } from "../fixtures/order-factory";

// The Orders Board through the real server (admin-orders spec "Board view"; matrix A17 to A20): the Table | Board
// switch, the 8 columns and their toolbar, per-state cards, moves by button and by dragging the top bar, refused
// drops, carousel swipes, the stale conflict, view-only admins, Show more, and axe in both locales. Orders carry
// the run's tag in the purchaser name, so `?q=<tag>` scopes every column to this run; they are removed after.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `e2ebrd${Date.now().toString(36)}`;
let admin: AdminAccount;
let viewer: AdminAccount;
let pool: pg.Pool;
const created = { orders: [] as string[], users: [] as string[] };
const ids: Record<string, string> = {};
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];

test.beforeAll(async () => {
  if (!process.env.DATABASE_ADMIN_URL) throw new Error("DATABASE_ADMIN_URL is needed to write order fixtures");
  admin = await createAdminAccount("+989125550861");
  viewer = await createAdminAccount("+989125550862", { permissions: ["view-orders"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_ADMIN_URL.replace(/\/[^/]*$/, `/${new URL(process.env.DATABASE_URL!).pathname.slice(1)}`) });
  const f = createOrderFactory(q as never);
  const buyer = await f.user();
  created.users.push(buyer);
  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);
  const make = async (key: string, options: Parameters<typeof f.order>[0]) => {
    const order = await f.order({ userId: buyer, ...options });
    created.orders.push(order.id);
    ids[key] = order.id;
    await q("UPDATE orders SET purchaser_given_name = $2, purchaser_family_name = $3 WHERE id = $1", [order.id, TAG, key]);
    return order;
  };
  await make("waiting", { state: "paid", createdAt: hoursAgo(30), lines: [{ sizeMl: 30 }, { sizeMl: 50, quantity: 2 }, { sizeMl: 100 }, { sizeMl: 75 }] });
  await make("drag", { state: "paid", createdAt: hoursAgo(3) });
  await make("stale", { state: "paid", createdAt: hoursAgo(2) });
  const blocked = await make("blocked", { state: "paid", createdAt: hoursAgo(1) });
  await f.cancellationRequest({ orderId: blocked.id, status: "pending", reason: "changed_mind" });
  await make("processing", { state: "processing", createdAt: hoursAgo(5), recipient: { givenName: "Mina", familyName: "Karimi" } });
  const shipped = await make("shipped", { state: "shipped", createdAt: hoursAgo(20) });
  await q("UPDATE orders SET tracking_code = 'RR123456789IR' WHERE id = $1", [shipped.id]);
  await make("refund", { state: "cancelled", paidAt: hoursAgo(40), createdAt: hoursAgo(41) });
  await make("delivered", { state: "delivered", createdAt: hoursAgo(60) });
  const pending = await make("pending", { state: "pending_payment", createdAt: new Date(Date.now() - 60_000) });
  await f.orderIntent({ orderId: pending.id });
  for (let n = 0; n < 22; n += 1) await make(`expired${n}`, { state: "expired", createdAt: hoursAgo(100 + n) });
});

test.afterAll(async () => {
  const orderIds = created.orders;
  for (const sql of ["DELETE FROM notification_outbox WHERE source_entity_id = ANY($1::text[])", "DELETE FROM notifications WHERE source_entity_id = ANY($1::text[])"]) await q(sql, [orderIds]).catch(() => undefined);
  const tables = ["payment_attempts", "payment_intents", "order_cancellation_requests", "order_delivery_corrections", "order_state_history", "order_items", "orders"];
  for (const table of tables) await q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`).catch(() => undefined);
  await q("DELETE FROM payment_attempts WHERE intent_id IN (SELECT id FROM payment_intents WHERE order_id = ANY($1))", [orderIds]).catch(() => undefined);
  for (const table of tables.slice(1)) await q(`DELETE FROM ${table} WHERE ${table === "orders" ? "id" : "order_id"} = ANY($1)`, [orderIds]).catch(() => undefined);
  for (const table of tables) await q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`).catch(() => undefined);
  await q("DELETE FROM users WHERE id = ANY($1)", [created.users]).catch(() => undefined);
  await q("DELETE FROM perfumes WHERE name_en = 'Factory perfume' AND id NOT IN (SELECT perfume_id FROM order_items)").catch(() => undefined);
  await q("DELETE FROM brands WHERE name_en LIKE 'Factory brand %' AND id NOT IN (SELECT brand_id FROM perfumes)").catch(() => undefined);
  await q("DELETE FROM media_objects WHERE object_key LIKE 'order-factory/%' AND id NOT IN (SELECT image_media_object_id FROM order_items)").catch(() => undefined);
  await pool?.end();
  await admin?.cleanup();
  await viewer?.cleanup();
});

const column = (page: Page, state: string) => page.locator(`[data-slot='board-column'][data-state='${state}']`);
const card = (page: Page, key: string) => page.locator(`[data-slot='board-card'][data-order-id='${ids[key]}']`);
const track = (page: Page) => page.locator("[data-slot='carousel-content'] > div").evaluate((element) => getComputedStyle(element).transform);

async function openBoard(page: Page, account: AdminAccount = admin, locale: "en" | "fa" = "en") {
  await account.signIn(page);
  await gotoHydrated(page, `${locale === "en" ? "/en" : ""}/admin/orders?q=${TAG}`);
  await page.locator("[data-slot='view-switch']").getByRole("button", { name: locale === "en" ? "Board" : "تابلو" }).click();
  await expect(page.locator("[data-slot='orders-board']")).toBeVisible();
  await expect(column(page, "paid").locator("[data-slot='board-card']").first()).toBeVisible();
}

/** Drags a card by its top bar onto a point inside another column, with real mouse input. */
async function dragBar(page: Page, from: Locator, to: Locator) {
  const bar = await from.locator("[data-slot='board-card-bar']").boundingBox();
  const target = await to.boundingBox();
  const viewport = (await page.locator("[data-slot='carousel-content']").boundingBox())!;
  if (!bar || !target) throw new Error("not visible");
  const x = Math.min(Math.max(target.x, viewport.x) + 80, viewport.x + viewport.width - 40);
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
  await page.mouse.down();
  await page.mouse.move(bar.x + bar.width / 2 + 5, bar.y + 20, { steps: 5 });
  await page.mouse.move(x, target.y + 160, { steps: 12 });
  await page.mouse.up();
}

test("the switch shows the Board: 8 columns in order, the tabs and State select hidden, the URL unchanged (A17)", async ({ page }) => {
  await openBoard(page);
  await expect(page).toHaveURL(new RegExp(`q=${TAG}$`));
  expect(await page.locator("[data-slot='board-column']").evaluateAll((columns) => columns.map((element) => element.getAttribute("data-state")))).toEqual(["pending_payment", "paid", "processing", "shipped", "delivered", "cancelled", "expired", "refunded"]);
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "State" })).toHaveCount(0);
  await expect(column(page, "paid").locator("[data-slot='board-column-count']")).toHaveText("4");
  // Paid is oldest first.
  expect(await column(page, "paid").locator("[data-slot='board-card']").evaluateAll((cards) => cards.map((element) => element.getAttribute("data-order-id")))).toEqual([ids.waiting, ids.drag, ids.stale, ids.blocked]);
  await page.locator("[data-slot='view-switch']").getByRole("button", { name: "Table" }).click();
  await expect(page.getByRole("tablist")).toBeVisible();
});

test("each state's card shows what that state needs (A18)", async ({ page }) => {
  await openBoard(page);
  const waiting = card(page, "waiting");
  await expect(waiting.locator("[data-slot='board-waiting-long']")).toHaveText("Waiting long");
  await expect(waiting.locator("[data-slot='board-lines'] li")).toHaveCount(4); // 3 lines and "and 1 more"
  await expect(waiting.getByText("and 1 more")).toBeVisible();
  await expect(waiting.locator("[data-slot='board-move']")).toHaveText("Start processing");
  await expect(card(page, "drag").locator("[data-slot='board-waiting-long']")).toHaveCount(0);
  const blocked = card(page, "blocked");
  await expect(blocked.locator("[data-slot='board-locked']")).toContainText("A cancellation request is waiting");
  await expect(blocked.locator("[data-drag-handle]")).toHaveCount(0);
  await expect(blocked.locator("[data-slot='board-move']")).toHaveCount(0);
  await expect(blocked.getByRole("link", { name: "Open request" })).toHaveAttribute("href", `/en/admin/orders/${ids.blocked}#cancellation-request`);
  await expect(card(page, "processing")).toContainText("Mina Karimi · Tehran");
  await expect(card(page, "pending").locator("[data-slot='board-deadline']")).toContainText("min left");
  await expect(card(page, "waiting").locator("[data-slot='board-card-link']")).toHaveAttribute("href", `/en/admin/orders/${ids.waiting}`);
  await page.getByRole("button", { name: "Next columns" }).click();
  await page.getByRole("button", { name: "Next columns" }).click();
  await expect(card(page, "shipped").locator("[data-slot='board-tracking']")).toContainText("RR123456789IR");
  await page.getByRole("button", { name: "Next columns" }).click();
  await page.getByRole("button", { name: "Next columns" }).click();
  await expect(card(page, "refund").locator("[data-slot='board-refund']")).toContainText("Refund pending");
  await expect(card(page, "refund").getByRole("link", { name: "Complete the refund" })).toBeVisible();
  await expect(card(page, "delivered").locator("[data-drag-handle]")).toHaveCount(0);
});

test("the buttons move a card one step: Processing at once, Shipped with a tracking code, Delivered after the confirm (A19)", async ({ page }) => {
  await openBoard(page);
  await card(page, "waiting").locator("[data-slot='board-move']").click();
  await expect(page.getByText("Order moved to processing")).toBeVisible();
  await expect(column(page, "processing").locator(`[data-order-id='${ids.waiting}']`)).toBeVisible();
  expect((await q("SELECT state FROM orders WHERE id = $1", [ids.waiting]))[0]!.state).toBe("processing");

  await column(page, "processing").locator(`[data-order-id='${ids.waiting}'] [data-slot='board-move']`).click();
  const ship = page.locator("[data-slot='order-ship-dialog']");
  await ship.getByLabel(/Tracking code/).fill("RR987654321IR");
  await ship.getByRole("button", { name: "Mark shipped" }).click();
  await expect(page.getByText("Order marked shipped")).toBeVisible();
  const shippedRow = (await q("SELECT state, tracking_code FROM orders WHERE id = $1", [ids.waiting]))[0]!;
  expect(shippedRow).toEqual({ state: "shipped", tracking_code: "RR987654321IR" });
  const shippedCard = column(page, "shipped").locator(`[data-order-id='${ids.waiting}']`);
  await expect(shippedCard.locator("[data-slot='board-tracking']")).toContainText("RR987654321IR");

  await shippedCard.locator("[data-slot='board-move']").click();
  const deliver = page.locator("[data-slot='order-deliver-dialog']");
  await deliver.getByRole("button", { name: "Cancel" }).click();
  expect((await q("SELECT state FROM orders WHERE id = $1", [ids.waiting]))[0]!.state).toBe("shipped");
  await shippedCard.locator("[data-slot='board-move']").click();
  await deliver.getByRole("button", { name: "Mark delivered" }).click();
  await expect(page.getByText("Order marked delivered")).toBeVisible();
  expect((await q("SELECT state FROM orders WHERE id = $1", [ids.waiting]))[0]!.state).toBe("delivered");
});

test("dragging a card's top bar onto the next column moves it; other columns refuse it (A19)", async ({ page }) => {
  await openBoard(page);
  // A backward drop (Processing → Paid) is refused while the card is held.
  const processingCard = card(page, "processing");
  const bar = (await processingCard.locator("[data-slot='board-card-bar']").boundingBox())!;
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
  await page.mouse.down();
  await page.mouse.move(bar.x + bar.width / 2 + 5, bar.y + 20, { steps: 5 });
  await expect(column(page, "paid")).toHaveAttribute("data-drop", "refused");
  await expect(column(page, "shipped")).toHaveAttribute("data-drop", "legal");
  const paid = (await column(page, "paid").boundingBox())!;
  await page.mouse.move(paid.x + paid.width / 2, paid.y + 160, { steps: 10 });
  await page.mouse.up();
  expect((await q("SELECT state FROM orders WHERE id = $1", [ids.processing]))[0]!.state).toBe("processing");

  await dragBar(page, card(page, "drag"), column(page, "processing"));
  await expect(page.getByText("Order moved to processing")).toBeVisible();
  await expect(column(page, "processing").locator(`[data-order-id='${ids.drag}']`)).toBeVisible();
  expect((await q("SELECT state FROM orders WHERE id = $1", [ids.drag]))[0]!.state).toBe("processing");
});

test("a swipe that starts off the top bar slides the carousel and moves nothing (A20)", async ({ page }) => {
  await openBoard(page);
  const before = await track(page);
  const lines = (await card(page, "stale").locator("[data-slot='board-card-link']").boundingBox())!;
  await page.mouse.move(lines.x + 10, lines.y + 30);
  await page.mouse.down();
  await page.mouse.move(lines.x + 120, lines.y + 32, { steps: 8 });
  await page.mouse.move(lines.x + 320, lines.y + 34, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => track(page)).not.toBe(before);
  expect((await q("SELECT state FROM orders WHERE id = $1", [ids.stale]))[0]!.state).toBe("paid");
});

test("holding a dragged card at the board's end edge slides the carousel (A20)", async ({ page }) => {
  await openBoard(page);
  const before = await track(page);
  await card(page, "stale").locator("[data-slot='board-card-bar']").scrollIntoViewIfNeeded();
  const bar = (await card(page, "stale").locator("[data-slot='board-card-bar']").boundingBox())!;
  const viewport = (await page.locator("[data-slot='carousel-content']").boundingBox())!;
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
  await page.mouse.down();
  await page.mouse.move(bar.x + bar.width / 2 + 5, bar.y + 20, { steps: 5 });
  // English is left to right: the end edge is on the right. A browser keeps firing `dragover` while a dragged card is
  // held still; Playwright's drag emulation fires none, so the test sends them.
  const x = viewport.x + viewport.width - 20;
  await page.mouse.move(x, bar.y + 40, { steps: 4 });
  for (let step = 0; step < 12; step += 1) {
    await page.evaluate(([px, py]) => document.elementFromPoint(px!, py!)?.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, clientX: px, clientY: py, dataTransfer: new DataTransfer() })), [x, bar.y + 40]);
    await page.waitForTimeout(100);
  }
  await expect.poll(() => track(page)).not.toBe(before);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect((await q("SELECT state FROM orders WHERE id = $1", [ids.stale]))[0]!.state).toBe("paid");
});

test("a card another admin already moved returns with the stale message (A19)", async ({ page }) => {
  await openBoard(page);
  await q("ALTER TABLE orders DISABLE TRIGGER ALL");
  await q("UPDATE orders SET state = 'processing' WHERE id = $1", [ids.stale]);
  await q("ALTER TABLE orders ENABLE TRIGGER ALL");
  await card(page, "stale").locator("[data-slot='board-move']").click();
  await expect(page.getByText("This order changed. Here's its current status.")).toBeVisible();
  await expect(column(page, "processing").locator(`[data-order-id='${ids.stale}']`)).toBeVisible();
});

test("a view-only admin sees the board without grips or move buttons", async ({ page }) => {
  await openBoard(page, viewer);
  await expect(page.locator("[data-drag-handle]")).toHaveCount(0);
  await expect(page.locator("[data-slot='board-move']")).toHaveCount(0);
  await expect(page.getByText("Fulfillment needs the “Manage order fulfillment” permission.")).toBeVisible();
});

test("a column shows 20 cards, then Show more loads the rest (A17)", async ({ page }) => {
  await openBoard(page);
  const expired = column(page, "expired");
  await expect(expired.locator("[data-slot='board-column-count']")).toHaveText("22");
  await expect(expired.locator("[data-slot='board-card']")).toHaveCount(20);
  await expired.locator("[data-slot='board-show-more']").click();
  await expect(expired.locator("[data-slot='board-card']")).toHaveCount(22);
  await expect(expired.locator("[data-slot='board-show-more']")).toHaveCount(0);
});

test("axe finds no violations on the Board in both locales", async ({ page }) => {
  for (const locale of ["fa", "en"] as const) {
    await openBoard(page, admin, locale);
    const results = await new AxeBuilder({ page }).include("[data-slot='orders-board']").analyze();
    expect(results.violations, locale).toEqual([]);
  }
});
