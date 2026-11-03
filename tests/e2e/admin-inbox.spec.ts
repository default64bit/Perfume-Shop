import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The admin inbox through the real server (admin-notifications spec "Bell and Popover", "Notifications page"; matrix
// N10 to N14): the bell and its badge, the Popover below and above `md`, the page's tabs, filter and paging, read
// state, Mark all as read, a task resolved elsewhere, the empty and error states, and axe in both locales, both
// colour schemes and two sizes.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial", timeout: 120_000 });

const PHONE = "+989125550332";
let admin: AdminAccount;
let pool: pg.Pool;
let adminId: string;

const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];
const inbox = (prefix = "") => `${prefix}/admin/notifications`;
const bell = (page: Page) => page.locator("[data-slot='inbox-bell-button']");

/** Opens the bell's Popover; the first click can land before hydration finishes on a cold dev server, so it clicks again only while closed. */
async function openPopover(page: Page) {
  const popover = page.locator("[data-slot='inbox-popover']");
  await expect(async () => {
    if (!(await popover.isVisible())) await bell(page).click({ timeout: 3000 });
    await expect(popover).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 25_000 });
  return popover;
}

/** One open review-moderation item, `minutesAgo` old; returns its id. */
async function seed(options: { minutesAgo?: number; resolved?: boolean; permission?: string; type?: string } = {}) {
  const key = crypto.randomUUID();
  const rows = await q(
    `INSERT INTO notifications (type, required_permission, source_entity_type, source_entity_id, tokens, dedupe_key, created_at, resolved_at)
     VALUES ($1, $2, 'review', $3, ARRAY['عطر','Oud'], $4, now() - ($5 || ' minutes')::interval, $6) RETURNING id`,
    [options.type ?? "review.awaiting_moderation", options.permission ?? "moderate-reviews", key, `e2e-inbox:${key}`, String(options.minutesAgo ?? 1), options.resolved ? new Date() : null],
  );
  return rows[0]!.id as string;
}
async function reset() {
  await q("DELETE FROM admin_notification_reads WHERE admin_user_id = $1", [adminId]);
  await q("DELETE FROM notifications WHERE dedupe_key LIKE 'e2e-inbox:%'");
}

test.beforeAll(async () => {
  admin = await createAdminAccount(PHONE, { permissions: ["moderate-reviews"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  adminId = (await q("SELECT id FROM users WHERE phone_e164 = $1", [PHONE]))[0]!.id as string;
});
test.beforeEach(reset);
test.afterAll(async () => {
  await reset();
  await pool?.end();
  await admin?.cleanup();
});

test("a visitor with no session cannot read the inbox (401)", async ({ request }) => {
  const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000";
  expect((await request.get(`${base}/api/v1/admin/notifications`)).status()).toBe(401);
  expect((await request.get(`${base}/api/v1/admin/nav-counts`)).status()).toBe(401);
});

test("the bell shows the unread count in its name, and the Popover lists open items @cross-browser", async ({ page }) => {
  await seed();
  await seed({ minutesAgo: 30 });
  await seed({ resolved: true });
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expect(bell(page)).toHaveAccessibleName("Notifications, 2 unread");
  const popover = await openPopover(page);
  await expect(popover.locator("[data-slot='inbox-item']")).toHaveCount(2);
  await expect(popover.getByText("A review of Oud is waiting for moderation.").first()).toBeVisible();
  await expect(popover.getByRole("link", { name: "View all" })).toHaveAttribute("href", "/en/admin/notifications");
  await expect(popover.getByRole("link", { name: "Notification settings" })).toHaveAttribute("href", "/en/admin/account/notifications");
});

test("Mark all as read in the Popover clears the badge and moves the items to its Read tab", async ({ page }) => {
  await seed();
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  const popover = await openPopover(page);
  await popover.locator("[data-slot='inbox-mark-all']").click();
  await expect(bell(page)).toHaveAccessibleName("Notifications");
  await expect(popover.locator("[data-slot='inbox-popover-empty']")).toBeVisible();
  await popover.getByRole("tab", { name: "Read", exact: true }).click();
  await expect(popover.locator("[data-slot='inbox-item']")).toHaveCount(1);
  await expect(popover.locator("[data-slot='inbox-unread-dot']")).toHaveCount(0);
});

test("below md the bell links straight to the page", async ({ page }) => {
  await seed();
  await page.setViewportSize({ width: 390, height: 844 });
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expect(bell(page)).toBeHidden();
  await page.locator("[data-slot='inbox-bell-link']").click();
  await expect(page).toHaveURL(/\/en\/admin\/notifications$/);
});

test("the page has Unread and All tabs, a done item dimmed, and URL state", async ({ page }) => {
  await seed();
  const doneId = await seed({ resolved: true });
  await admin.signIn(page);
  await gotoHydrated(page, inbox("/en"));
  const list = page.locator("[data-slot='inbox-list']");
  await expect(list.locator("[data-slot='inbox-item']")).toHaveCount(1);
  await page.getByRole("tab", { name: "All" }).click();
  await expect(page).toHaveURL(/tab=all/);
  await expect(list.locator("[data-slot='inbox-item']")).toHaveCount(2);
  await expect(list.locator(`[data-done='true']`)).toHaveCount(1);
  await expect(list.locator("[data-done='true'] [data-slot='inbox-state']")).toHaveText("Done");
  expect(doneId).toBeTruthy();
});

test("marking one item read and unread from its menu moves it between the tabs", async ({ page }) => {
  await seed();
  await admin.signIn(page);
  await gotoHydrated(page, inbox("/en"));
  const item = page.locator("[data-slot='inbox-item']").first();
  await item.getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Mark as read" }).click();
  await expect(page.locator("[data-slot='inbox-empty']")).toHaveText("You're all caught up");
  await page.getByRole("tab", { name: "All" }).click();
  await page.locator("[data-slot='inbox-item']").first().getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Mark as unread" }).click();
  await expect(page.locator("[data-slot='inbox-unread-dot']")).toHaveCount(1);
});

test("clicking an item marks it read and opens its link", async ({ page }) => {
  const id = await seed();
  await admin.signIn(page);
  await gotoHydrated(page, inbox("/en"));
  await page.locator("[data-slot='inbox-item'] a").first().click();
  await expect(page).toHaveURL(/\/en\/admin\/reviews\?review=/);
  const rows = await q("SELECT 1 FROM admin_notification_reads WHERE notification_id = $1 AND admin_user_id = $2", [id, adminId]);
  expect(rows).toHaveLength(1);
});

test("Mark all as read on the page leaves an item that arrives later unread", async ({ page }) => {
  await seed();
  await admin.signIn(page);
  await gotoHydrated(page, inbox("/en"));
  await page.locator("[data-slot='inbox-mark-all']").click();
  await expect(page.locator("[data-slot='inbox-empty']")).toBeVisible();
  await seed();
  await page.reload();
  await expect(page.locator("[data-slot='inbox-item']")).toHaveCount(1);
});

test("shows each notification as a card and loads further batches of 20 while scrolling", async ({ page }) => {
  for (let n = 0; n < 23; n += 1) await seed({ minutesAgo: n + 1 });
  await admin.signIn(page);
  await gotoHydrated(page, inbox("/en"));
  await expect(page.locator("[data-slot='inbox-item'][data-variant='card']").first()).toBeVisible();
  await expect(page.locator("[data-slot='table-next']")).toHaveCount(0);
  await page.locator("[data-slot='inbox-more']").scrollIntoViewIfNeeded();
  await expect(page.locator("[data-slot='inbox-item']")).toHaveCount(23);
  await expect(page.locator("[data-slot='inbox-end']")).toHaveText("You've reached the end.");
  await expect(page).not.toHaveURL(/page=/);
});

test("the Type select offers only the types the admin can see and filters", async ({ page }) => {
  await seed();
  await admin.signIn(page);
  await gotoHydrated(page, inbox("/en"));
  await page.locator("[data-slot='inbox-type']").click();
  await expect(page.getByRole("option")).toHaveText(["All types", "Review waiting for moderation"]);
  await page.getByRole("option", { name: "Review waiting for moderation" }).click();
  await expect(page).toHaveURL(/type=review\.awaiting_moderation/);
});

test("an item for a permission the admin lacks is a 404 and never listed", async ({ page }) => {
  const hidden = await seed({ permission: "issue-refunds", type: "refund.awaiting_completion" });
  await admin.signIn(page);
  await gotoHydrated(page, inbox("/en"));
  await expect(page.locator("[data-slot='inbox-empty']")).toBeVisible();
  const origin = new URL(page.url()).origin;
  const response = await page.request.post(`${origin}/api/v1/admin/notifications/${hidden}/read`, { headers: { origin } });
  expect(response.status()).toBe(404);
});

test("shows the empty state, an error with Retry, and recovers", async ({ page }) => {
  await admin.signIn(page);
  let fail = true;
  await page.route("**/api/v1/admin/notifications?*", (route) => (fail ? route.fulfill({ status: 500, json: {} }) : route.continue()));
  await gotoHydrated(page, inbox("/en"));
  await expect(page.locator("[data-slot='inbox-error']")).toContainText("Couldn't load your notifications.");
  fail = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.locator("[data-slot='inbox-empty']")).toHaveText("You're all caught up");
  await page.getByRole("tab", { name: "All" }).click();
  await expect(page.locator("[data-slot='inbox-empty']")).toHaveText("No notifications yet");
});

test("the bell still works with no badge when the counts call fails", async ({ page }) => {
  await seed();
  await page.route("**/api/v1/admin/nav-counts", (route) => route.fulfill({ status: 500, json: {} }));
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expect(bell(page)).toHaveAccessibleName("Notifications");
  await openPopover(page);
  await expect(page.locator("[data-slot='inbox-popover'] [data-slot='inbox-item']")).toHaveCount(1);
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the bell, Popover and page pass axe, in the right direction`, async ({ page }) => {
        await seed();
        await seed({ resolved: true, minutesAgo: 90 });
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await admin.signIn(page);
        const prefix = locale === "en" ? "/en" : "";
        await gotoHydrated(page, `${prefix}/admin`);
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
        const excluded = "[data-slot='breadcrumb-item']";
        if (size === "1440") {
          const popover = await openPopover(page);
          await expect(popover.locator("[data-slot='inbox-item']")).toHaveCount(1);
          await page.waitForFunction(() => document.getAnimations().every((a) => a.playState === "finished"));
          expect((await new AxeBuilder({ page }).exclude(excluded).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
          await page.keyboard.press("Escape");
        } else {
          await expect(page.locator("[data-slot='inbox-bell-link']")).toBeVisible();
        }
        await gotoHydrated(page, inbox(prefix) + "?tab=all");
        await expect(page.locator("[data-slot='inbox-item']")).toHaveCount(2);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        await page.waitForFunction(() => document.getAnimations().every((a) => a.playState === "finished"));
        const violations = (await new AxeBuilder({ page }).exclude(excluded).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
        expect(violations).toEqual([]);
      });
    }
  }
}
