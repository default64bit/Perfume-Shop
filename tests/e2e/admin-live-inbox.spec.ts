import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";
import { createOrderFactory } from "../fixtures/order-factory";
import { toLocaleDigits } from "../../shared/utils/locale-digits";

// The live inbox through the real server (issue #435; admin-shell spec "nav-counts", admin-notifications spec "Live inbox"):
// a paid order created while the Orders page is open shows up in its list, in the menu badge, on the bell and in the tab title
// within one 20-second poll, with no reload, in Persian and in English.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial", timeout: 120_000 });

const PHONE = "+989125550435";
const TAG = `e2elive${Date.now().toString(36)}`;
let admin: AdminAccount;
let pool: pg.Pool;
let buyer: string;
const created = { orders: [] as string[], notifications: [] as string[] };

const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];

test.beforeAll(async () => {
  admin = await createAdminAccount(PHONE, { permissions: ["view-orders", "manage-order-fulfillment"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  buyer = await createOrderFactory(q as never).user();
});

test.afterAll(async () => {
  await q("DELETE FROM notifications WHERE id = ANY($1)", [created.notifications]).catch(() => undefined);
  await q("DELETE FROM order_items WHERE order_id = ANY($1)", [created.orders]).catch(() => undefined);
  await q("DELETE FROM orders WHERE id = ANY($1)", [created.orders]).catch(() => undefined);
  await q("DELETE FROM users WHERE id = $1", [buyer]).catch(() => undefined);
  await pool?.end();
  await admin?.cleanup();
});

/** A paid order and its "waiting to be processed" inbox item, as checkout settlement creates them. */
async function payOrder(name: string) {
  const order = await createOrderFactory(q as never).order({ userId: buyer, state: "paid", createdAt: new Date() });
  created.orders.push(order.id);
  await q("UPDATE orders SET purchaser_given_name = $2, purchaser_family_name = $3 WHERE id = $1", [order.id, TAG, name]);
  const key = crypto.randomUUID();
  const rows = await q(
    `INSERT INTO notifications (type, required_permission, source_entity_type, source_entity_id, tokens, dedupe_key)
     VALUES ('order.awaiting_processing', 'manage-order-fulfillment', 'order', $1, ARRAY[$2, '100000'], $3) RETURNING id`,
    [order.id, String(order.orderNumber), `e2e-live:${key}`],
  );
  created.notifications.push(rows[0]!.id as string);
  return order;
}

for (const [locale, prefix] of [["fa", ""], ["en", "/en"]] as const) {
  test(`a new paid order appears within one poll, with the badge, bell and tab title updated (${locale})`, async ({ page }: { page: Page }) => {
    await admin.signIn(page);
    await gotoHydrated(page, `${prefix}/admin/orders`);

    const bell = page.locator("[data-slot='inbox-bell-button']");
    const menuBadge = page.locator("li:has(a[href$='/admin/orders']) [data-slot='admin-nav-count']");
    // Wait for the first counts, then take the badge baseline (other runs may have left orders needing action).
    await expect(bell).toHaveAttribute("aria-label", /.+/);
    await expect(page.locator("[data-slot='list-loading']")).toHaveCount(0, { timeout: 20_000 });
    const badgeBefore = (await menuBadge.count()) ? Number((await menuBadge.first().innerText()).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).replace("+", "")) : 0;

    // The bell's name carries the count ("Notifications, 3 unread"); no count in it means none.
    const toAscii = (text: string) => text.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
    const unreadBefore = Number(/\d+/.exec(toAscii((await bell.getAttribute("aria-label")) ?? ""))?.[0] ?? 0);

    const name = `Live${locale}${Date.now().toString(36)}`;
    await payOrder(name);
    const unread = unreadBefore + 1;

    // Within one 20-second poll (plus a margin for the dev server), without any navigation or reload.
    const marker = await page.evaluate(() => ((window as unknown as { __live?: string }).__live = "kept"));
    await expect(page.locator("tbody tr", { hasText: name })).toBeVisible({ timeout: 40_000 });
    await expect(menuBadge.first()).toHaveText(toLocaleDigits(String(badgeBefore + 1), locale), { timeout: 5_000 });
    await expect(page).toHaveTitle(new RegExp(`^\\(${toLocaleDigits(String(unread), locale)}\\) `), { timeout: 5_000 });
    expect(await page.title()).toContain(locale === "fa" ? "مدیریت پیدا" : "Peyda Admin");
    expect(await page.title()).toContain(locale === "fa" ? "سفارش" : "Orders");
    await expect(bell).toHaveAttribute("aria-label", new RegExp(toLocaleDigits(String(unread), locale)));
    expect(await page.evaluate(() => (window as unknown as { __live?: string }).__live)).toBe(marker);
  });
}
