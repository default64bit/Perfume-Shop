import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The admin's own Notification settings page through the real server (admin-notifications spec "Notification
// settings page"; matrix N8 for its states): not connected with the bot link, connected with the switch, degraded,
// not available (the server's answer is replaced, since the kill switch is a deployment setting), saving with its
// audit event, the user-menu entry in both locales, and axe in both locales, both colour schemes and two sizes.
// The dev server runs with a placeholder bot, so the Telegram channel is operational; nothing calls Telegram.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial", timeout: 60_000 });

const PHONE = "+989125550331";
let admin: AdminAccount;
let pool: pg.Pool;
let adminId: string;

const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];
const page_ = (prefix = "") => `${prefix}/admin/account/notifications`;
const card = (page: Page) => page.locator("[data-slot='channel-telegram']");

async function bind() {
  await q("INSERT INTO admin_telegram_bindings (admin_user_id, telegram_user_id, chat_id, phone_e164, status) VALUES ($1, 9100331, 9100331, $2, 'active')", [adminId, PHONE]);
}
async function reset() {
  await q("DELETE FROM admin_telegram_bindings WHERE admin_user_id = $1", [adminId]);
  await q("DELETE FROM admin_notification_channel_preferences WHERE admin_user_id = $1", [adminId]);
  await q("DELETE FROM admin_notification_settings WHERE admin_user_id = $1", [adminId]);
  await q("DELETE FROM notification_channel_health WHERE channel = 'telegram'");
}

test.beforeAll(async () => {
  // A throwaway role with no admin permission at all: the page needs none.
  admin = await createAdminAccount(PHONE, { permissions: ["manage-shop-content"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  adminId = (await q("SELECT id FROM users WHERE phone_e164 = $1", [PHONE]))[0]!.id as string;
});
test.beforeEach(reset);
test.afterAll(async () => {
  await reset();
  await pool?.end();
  await admin?.cleanup();
});

test("a visitor with no session cannot read or save the settings (401)", async ({ request }) => {
  const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000";
  expect((await request.get(`${base}/api/v1/admin/account/notification-settings`)).status()).toBe(401);
});

test("an admin who is not connected sees the bot link and no switch", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, page_("/en"));
  await expect(page.locator("[data-slot='inbox-note']")).toHaveText("Your admin inbox always shows every notification you have access to.");
  await expect(card(page)).toContainText("Not connected");
  const link = card(page).getByRole("link", { name: "Open the bot to connect" });
  await expect(link).toHaveAttribute("href", "https://t.me/perfume_e2e_bot?start=connect");
  await expect(card(page).getByRole("switch")).toHaveCount(0);
});

test("a connected admin mutes Telegram and picks English; the save is audited and persists", async ({ page }) => {
  await bind();
  await admin.signIn(page);
  await gotoHydrated(page, page_("/en"));
  const toggle = card(page).getByRole("switch", { name: "Send my notifications to Telegram" });
  await expect(toggle).toBeChecked();
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();
  await toggle.click();
  await page.getByRole("combobox", { name: "Message language" }).click();
  await page.getByRole("option", { name: "English" }).click();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByText("Notification settings saved.")).toBeVisible();
  await expect(save).toBeDisabled();

  expect(await q("SELECT enabled FROM admin_notification_channel_preferences WHERE admin_user_id = $1 AND channel = 'telegram'", [adminId])).toEqual([{ enabled: false }]);
  expect(await q("SELECT message_locale FROM admin_notification_settings WHERE admin_user_id = $1", [adminId])).toEqual([{ message_locale: "en" }]);
  const [event] = await q("SELECT entity_id, change_summary FROM admin_audit_events WHERE action = 'admin_notification_preference.update' AND actor_user_id = $1 ORDER BY created_at DESC LIMIT 1", [adminId]);
  expect(event).toMatchObject({ entity_id: adminId, change_summary: { telegram: { from: true, to: false }, locale: { from: "fa", to: "en" } } });
  expect(JSON.stringify(event)).not.toContain("9100331"); // the chat id never reaches the audit log

  await page.reload();
  await expect(card(page).getByRole("switch")).not.toBeChecked();
  await expect(page.getByRole("combobox", { name: "Message language" })).toContainText("English");
});

test("a degraded channel says since when, and the inbox note stays", async ({ page }) => {
  await bind();
  await q("INSERT INTO notification_channel_health (channel, status, since, consecutive_failures, last_failure_category, next_probe_at) VALUES ('telegram', 'degraded', now() - interval '1 hour', 10, 'network_error', now() + interval '5 minutes')");
  await admin.signIn(page);
  await gotoHydrated(page, page_("/en"));
  await expect(card(page)).toContainText(/Temporarily unavailable since .+\. Your inbox still has everything\./);
  await expect(card(page).locator("[data-slot='channel-state']")).toHaveText("Temporarily unavailable");
});

test("a channel the shop has not set up reads 'Not available in this shop' and its switch is disabled", async ({ page }) => {
  await admin.signIn(page);
  await page.route("**/api/v1/admin/account/notification-settings", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { locale: "fa", channels: [{ key: "telegram", availability: "not_configured", connected: false, enabled: true, since: null, connectUrl: null }] } })
      : route.continue(),
  );
  await gotoHydrated(page, page_("/en"));
  await expect(card(page)).toContainText("Not available in this shop");
  await expect(card(page).getByRole("switch")).toBeDisabled();
  await expect(card(page).getByRole("link")).toHaveCount(0);
});

test("a failed load offers Retry, and a failed save keeps the edits and says so", async ({ page }) => {
  await bind();
  await admin.signIn(page);
  let fail = true;
  await page.route("**/api/v1/admin/account/notification-settings", (route) => (fail && route.request().method() === "GET" ? route.fulfill({ status: 500, json: {} }) : route.continue()));
  await gotoHydrated(page, page_("/en"));
  await expect(page.getByRole("alert")).toContainText("Couldn't load your notification settings.");
  fail = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(card(page).getByRole("switch")).toBeVisible();
  await page.route("**/api/v1/admin/account/notification-settings", (route) => (route.request().method() === "PUT" ? route.fulfill({ status: 500, json: {} }) : route.continue()));
  await card(page).getByRole("switch").click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Couldn't save your settings. Please try again.")).toBeVisible();
  await expect(card(page).getByRole("switch")).not.toBeChecked();
});

test("the page has Your account and This device sections; the sound switch is on by default and persists across a reload without Save", async ({ page }) => {
  await bind();
  await admin.signIn(page);
  await gotoHydrated(page, page_("/en"));
  await expect(page.getByRole("heading", { level: 2, name: "Your account" })).toBeVisible();
  await expect(page.locator("[data-slot='your-account']")).toContainText("Applies to every browser you use");
  await expect(page.getByRole("heading", { level: 2, name: "This device" })).toBeVisible();
  await expect(page.locator("[data-slot='this-device']")).toContainText("Only this browser on this computer");
  // Telegram, language and Save belong to Your account; the sound switch is outside the Save form.
  await expect(page.locator("[data-slot='your-account']").getByRole("button", { name: "Save", exact: true })).toBeVisible();
  await expect(page.locator("[data-slot='your-account-form'] [data-slot='device-sound']")).toHaveCount(0);

  const auditBefore = (await q("SELECT 1 FROM admin_audit_events WHERE actor_user_id = $1 AND action = 'admin_notification_preference.update'", [adminId])).length;
  const sound = page.getByRole("switch", { name: "Play a sound on this device" });
  await expect(sound).toBeChecked();
  await sound.click();
  await expect(sound).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled(); // immediate, not part of Save
  expect(await page.evaluate(() => localStorage.getItem("peyda-admin:sound"))).toBe("false");
  expect((await q("SELECT 1 FROM admin_audit_events WHERE actor_user_id = $1 AND action = 'admin_notification_preference.update'", [adminId])).length).toBe(auditBefore);

  await page.reload();
  await expect(page.getByRole("switch", { name: "Play a sound on this device" })).not.toBeChecked();
  await page.getByRole("switch", { name: "Play a sound on this device" }).click();
  await expect(page.getByRole("switch", { name: "Play a sound on this device" })).toBeChecked();
  await page.reload();
  await expect(page.getByRole("switch", { name: "Play a sound on this device" })).toBeChecked();
});

test("fa: the sections and the sound switch read in Persian", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, page_());
  await expect(page.getByRole("heading", { level: 2, name: "حساب شما" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "این دستگاه" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "پخش صدا روی این دستگاه" })).toBeChecked();
});

for (const [locale, prefix, label, heading] of [["en", "/en", "Notification settings", "Notification settings"], ["fa", "", "تنظیمات اعلان", "تنظیمات اعلان‌ها"]] as const) {
  test(`${locale}: the user menu opens the settings page`, async ({ page }) => {
    await admin.signIn(page);
    await gotoHydrated(page, `${prefix}/admin`);
    await page.getByRole("button", { name: locale === "en" ? "Account menu" : "منوی حساب" }).click();
    await page.getByRole("menuitem", { name: label }).click();
    await expect(page).toHaveURL(new RegExp(`${prefix}/admin/account/notifications$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
  });
}

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the settings page passes axe, in the right direction`, async ({ page }) => {
        await bind();
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await admin.signIn(page);
        await gotoHydrated(page, page_(locale === "en" ? "/en" : ""));
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
        expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(scheme === "dark");
        await expect(card(page).getByRole("switch")).toBeVisible();
        await expect(page.locator("[data-slot='device-sound']")).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        await page.waitForFunction(() => document.getAnimations().length === 0);
        const violations = (await new AxeBuilder({ page }).exclude("[data-slot='breadcrumb-item']").analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
        expect(violations).toEqual([]);
      });
    }
  }
}
