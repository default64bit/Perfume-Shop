import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// Editing, enabling, disabling and deleting a Promotion in the admin Promotions tab (admin-promotions spec):
// the row menu, the dialog opened on the saved values, the stale-copy refusal, the confirms, and the audit
// event each change leaves. Promotions are written through the superuser connection and removed afterwards.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `e2epromo${Date.now()}`;
const HOUR = 3_600_000;
let admin: AdminAccount;
let pool: pg.Pool;
const ids: Record<string, string> = {};

const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];
const add = async (key: string, over: { enabled?: boolean } = {}) => {
  const [row] = await q(
    `INSERT INTO promotions (title_fa, title_en, percentage, starts_at, ends_at, enabled) VALUES ($1, $2, 20, $3, $4, $5) RETURNING id`,
    [`${TAG}-فا-${key}`, `${TAG}-${key}`, new Date(Date.now() - HOUR), new Date(Date.now() + 24 * HOUR), over.enabled ?? true],
  );
  ids[key] = row!.id as string;
};
const audit = (key: string) => q("SELECT action, entity_type, change_summary FROM admin_audit_events WHERE entity_id = $1 ORDER BY created_at, id", [ids[key]]);

const row = (page: Page, key: string) => page.locator("tbody tr").filter({ hasText: `${TAG}-${key}` });
const dialog = (page: Page) => page.locator('[data-slot="promotion-dialog"]');
const openMenu = (page: Page, key: string) => row(page, key).getByRole("button", { name: /Actions for/ }).click();
const toast = (page: Page) => page.locator("[data-sonner-toast]").first();
const visit = (page: Page, locale: "en" | "fa" = "en") => gotoHydrated(page, `${locale === "en" ? "/en" : ""}/admin/discounts?tab=promotions&q=${TAG}`);

test.beforeAll(async () => {
  admin = await createAdminAccount("+989125550741", { permissions: ["manage-discounts"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  for (const key of ["EDIT", "STALE", "SWITCH", "GONE"]) await add(key);
});

test.afterAll(async () => {
  await q("DELETE FROM admin_audit_events WHERE entity_type = 'promotion' AND entity_id = ANY($1::text[])", [Object.values(ids)]).catch(() => undefined);
  await q("DELETE FROM promotions WHERE title_en LIKE $1", [`${TAG}%`]).catch(() => undefined);
  await pool?.end();
  await admin?.cleanup();
});

test("the menu offers Edit, Disable and Delete, and Edit opens the dialog on the saved values and saves with an audit event", async ({ page }) => {
  await admin.signIn(page);
  await visit(page);
  await openMenu(page, "EDIT");
  await expect(page.getByRole("menuitem")).toHaveText(["Edit", "Disable", "Delete"]);
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByRole("heading", { name: "Edit promotion" })).toBeVisible();
  await expect(dialog(page).getByLabel("English title")).toHaveValue(`${TAG}-EDIT`);
  await expect(dialog(page).getByLabel("Percentage")).toHaveValue("20");

  await dialog(page).getByLabel("English title").fill(`${TAG}-EDIT renamed`);
  await dialog(page).getByLabel("Percentage").fill("35");
  await dialog(page).getByRole("button", { name: "Save changes" }).click();
  await expect(toast(page)).toContainText("Saved. Shoppers will see the change within about a minute.");
  await expect(row(page, "EDIT renamed")).toContainText("35%");

  const [update] = await audit("EDIT");
  expect(update).toMatchObject({ action: "promotion.update", entity_type: "promotion" });
  expect(update!.change_summary).toEqual({ titleEn: { from: `${TAG}-EDIT`, to: `${TAG}-EDIT renamed` }, percentage: { from: 20, to: 35 } });
});

test("the dialog opens on the Persian values in Persian", async ({ page }) => {
  await admin.signIn(page);
  await visit(page, "fa");
  await page.locator("tbody tr").filter({ hasText: `${TAG}-فا-SWITCH` }).getByRole("button", { name: /عملیات برای/ }).click();
  await page.getByRole("menuitem", { name: "ویرایش" }).click();
  await expect(dialog(page).getByRole("heading", { name: "ویرایش پیشنهاد" })).toBeVisible();
  await expect(dialog(page).getByLabel("عنوان فارسی", { exact: true })).toHaveValue(`${TAG}-فا-SWITCH`);
});

test("a stale edit shows the conflict, keeps the other admin's change and refreshes the list", async ({ page }) => {
  await admin.signIn(page);
  await visit(page);
  await openMenu(page, "STALE");
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await expect(dialog(page)).toBeVisible();
  await q("UPDATE promotions SET percentage = 25, updated_at = now() WHERE id = $1", [ids.STALE]); // another admin saved first
  await dialog(page).getByLabel("Percentage").fill("40");
  await dialog(page).getByRole("button", { name: "Save changes" }).click();
  await expect(toast(page)).toContainText("changed by someone else");
  await expect(dialog(page)).toHaveCount(0);
  await expect(row(page, "STALE")).toContainText("25%");
  expect((await q("SELECT percentage FROM promotions WHERE id = $1", [ids.STALE]))[0]!.percentage).toBe(25);
});

test("Disable asks first, Enable does not, and each leaves its audit event", async ({ page }) => {
  await admin.signIn(page);
  await visit(page);
  await openMenu(page, "SWITCH");
  await page.getByRole("menuitem", { name: "Disable" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("It stops lowering prices right away.");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  expect((await q("SELECT enabled FROM promotions WHERE id = $1", [ids.SWITCH]))[0]!.enabled).toBe(true);

  await openMenu(page, "SWITCH");
  await page.getByRole("menuitem", { name: "Disable" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Disable" }).click();
  await expect(toast(page)).toContainText("Promotion disabled");
  await expect(row(page, "SWITCH").locator('[data-slot="badge"]')).toHaveText("Disabled");

  await openMenu(page, "SWITCH");
  await expect(page.getByRole("menuitem")).toHaveText(["Edit", "Enable", "Delete"]);
  await page.getByRole("menuitem", { name: "Enable" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(row(page, "SWITCH").locator('[data-slot="badge"]')).toHaveText("Active");

  const events = await audit("SWITCH");
  expect(events.map((event) => event.action)).toEqual(["promotion.disable", "promotion.enable"]);
  expect(events[0]!.change_summary).toEqual({ titleFa: `${TAG}-فا-SWITCH`, titleEn: `${TAG}-SWITCH` });
});

test("Delete asks first, removes the Promotion and records the titles and percentage", async ({ page }) => {
  await admin.signIn(page);
  await visit(page);
  await openMenu(page, "GONE");
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.getByRole("alertdialog")).toContainText(`Delete ${TAG}-GONE?`);
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(toast(page)).toContainText("Promotion deleted");
  await expect(row(page, "GONE")).toHaveCount(0);
  expect(await q("SELECT 1 FROM promotions WHERE id = $1", [ids.GONE])).toEqual([]);
  const [event] = await audit("GONE");
  expect(event).toMatchObject({ action: "promotion.delete", entity_type: "promotion", change_summary: { titleFa: `${TAG}-فا-GONE`, titleEn: `${TAG}-GONE`, percentage: 20 } });
});
