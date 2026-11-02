import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createDiscountFactory } from "../fixtures/discount-factory";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";
import { splitInstant } from "../../shared/utils/tehran-time";

// The admin Discounts page through the real server (admin-discounts spec): the list with its status
// badges and usage, search and the status filter in the URL, create and edit in one dialog with the
// Jalali date entry, locked fields on a used code, the confirms, the states, and axe in both locales,
// both colour schemes and two screen sizes. Reservations need orders, which are append-only for the
// app role, so the fixtures are written and removed through the superuser connection.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `e2edisc${Date.now()}`.toUpperCase();
const DAY = 86_400_000;
let admin: AdminAccount;
let outsider: AdminAccount;
let pool: pg.Pool;
const userIds: string[] = [];
const codeIds: Record<string, string> = {};

const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];

test.beforeAll(async () => {
  if (!process.env.DATABASE_ADMIN_URL) throw new Error("DATABASE_ADMIN_URL is needed to write reservation fixtures");
  admin = await createAdminAccount("+989125550331", { permissions: ["manage-discounts"] });
  outsider = await createAdminAccount("+989125550332", { permissions: ["view-orders"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_ADMIN_URL.replace(/\/[^/]*$/, `/${new URL(process.env.DATABASE_URL!).pathname.slice(1)}`) });
  const wallets = createWalletFactory(q);
  const d = createDiscountFactory(q);
  const now = Date.now();
  const current = { startsAt: new Date(now - DAY), endsAt: new Date(now + 30 * DAY) };
  const add = async (key: string, over: Parameters<typeof d.discount>[0]) => (codeIds[key] = (await d.discount({ code: `${TAG}-${key}`, ...over })).id);
  const shopper = async () => {
    const id = await wallets.user();
    userIds.push(id);
    return id;
  };
  await add("ACTIVE", { ...current, percentage: 10, minSubtotalToman: 500_000, createdAt: new Date(now - 10_000) });
  await add("SOON", { startsAt: new Date(now + 5 * DAY), endsAt: new Date(now + 20 * DAY), percentage: 15, createdAt: new Date(now - 20_000) });
  await add("OLD", { startsAt: new Date(now - 20 * DAY), endsAt: new Date(now - 5 * DAY), percentage: 5, createdAt: new Date(now - 30_000) });
  await add("OFF", { ...current, enabled: false, percentage: 20, createdAt: new Date(now - 40_000) });
  const usedUp = await add("FULL", { ...current, maxRedemptions: 1, percentage: 25, createdAt: new Date(now - 50_000) });
  await d.reservation({ discountCodeId: usedUp, userId: await shopper() });
  const used = await add("USED", { ...current, maxRedemptions: 50, percentage: 30, createdAt: new Date(now - 60_000) });
  await d.reservation({ discountCodeId: used, userId: await shopper(), status: "consumed" });
  await d.reservation({ discountCodeId: used, userId: await shopper() });
});
test.afterAll(async () => {
  const codes = `SELECT id FROM discount_codes WHERE code LIKE '${TAG}%'`;
  const orders = "SELECT id FROM orders WHERE user_id = ANY($1)";
  const removals: [string, string, unknown[]][] = [
    ["discount_reservations", `discount_code_id IN (${codes})`, []],
    ["discount_codes", `code LIKE '${TAG}%'`, []],
    ["order_state_history", `order_id IN (${orders})`, [userIds]],
    ["order_items", `order_id IN (${orders})`, [userIds]],
    ["orders", "user_id = ANY($1)", [userIds]],
  ];
  for (const [table, where, params] of removals) {
    await q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
    await q(`DELETE FROM ${table} WHERE ${where}`, params);
    await q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
  }
  await q("DELETE FROM users WHERE id = ANY($1)", [userIds]).catch(() => undefined);
  await pool?.end();
  await admin?.cleanup();
  await outsider?.cleanup();
});

const rows = (page: Page) => page.locator("tbody tr");
const row = (page: Page, key: string) => rows(page).filter({ hasText: `${TAG}-${key}` });
const dialog = (page: Page) => page.locator('[data-slot="discount-dialog"]');
const open = (page: Page, key: string) => row(page, key).getByRole("button", { name: /Actions for/ }).click();
/** Opens a date picker, moves to next month (so the day is always after the default start of now) and picks a day. */
const pickDay = async (page: Page, trigger: string, index = 14) => {
  await dialog(page).locator(`[data-slot="date-trigger"][aria-label^="${trigger}"]`).click();
  await page.locator('[data-slot="calendar-next-button"]').click();
  await page.locator('[data-slot="calendar-cell-trigger"]:not([data-outside-view])').nth(index).click();
};

test("the list: columns, status badges, usage with pending, search and the status filter in the URL", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/discounts?q=${TAG}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Discounts");
  await expect(rows(page)).toHaveCount(6);
  await expect(page.getByRole("columnheader")).toHaveText(["Code", "Percentage", "Window", "Minimum", "Usage", "Status", "Actions"]);
  const badge = async (key: string) => (await row(page, key).locator('[data-slot="badge"]').allTextContents()).join("");
  expect({ active: await badge("ACTIVE"), soon: await badge("SOON"), old: await badge("OLD"), off: await badge("OFF"), full: await badge("FULL"), used: await badge("USED") }).toEqual({
    active: "Active", soon: "Scheduled", old: "Ended", off: "Disabled", full: "Used up", used: "Active",
  });
  await expect(row(page, "ACTIVE")).toContainText("10%");
  await expect(row(page, "ACTIVE")).toContainText("500,000 Toman");
  await expect(row(page, "SOON")).toContainText("—");
  await expect(row(page, "USED")).toContainText("2 / 50");
  await expect(row(page, "USED")).toContainText("1 pending");
  await expect(row(page, "FULL")).toContainText("1 / 1");
  await expect(row(page, "ACTIVE")).toContainText("From");
  // Newest first.
  await expect(rows(page).first()).toContainText(`${TAG}-ACTIVE`);

  await page.getByRole("combobox", { name: "Status" }).click();
  await page.getByRole("option", { name: "Scheduled" }).click();
  await expect(page).toHaveURL(/status=scheduled/);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText(`${TAG}-SOON`);
  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await expect(page).toHaveURL(/\/en\/admin\/discounts$/);

  await page.getByRole("searchbox", { name: "Search codes" }).fill(`${TAG}-fu`);
  await expect(page).toHaveURL(/q=/);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("Used up");
  await gotoHydrated(page, "/en/admin/discounts?status=bogus&page=0");
  await expect(page.getByRole("combobox", { name: "Status" })).toContainText("All statuses");
});

test("create: validation, a duplicate in another case, and a new code appearing in the list", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/discounts?q=${TAG}`);
  await page.locator('[data-slot="new-discount"]').first().click();
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByRole("button", { name: "Create code" }).click();
  await expect(dialog(page).getByRole("alert").filter({ hasText: "This field is required" })).toHaveCount(2); // code and percentage
  await expect(dialog(page).getByRole("alert").filter({ hasText: "Choose a date and a time" })).toBeVisible(); // the end
  await dialog(page).getByLabel("Code", { exact: true }).fill("a!");
  await dialog(page).getByLabel("Percentage").fill("0");
  await dialog(page).getByRole("button", { name: "Create code" }).click();
  await expect(dialog(page).getByRole("alert").filter({ hasText: "at least 3 characters" })).toBeVisible();
  await expect(dialog(page).getByRole("alert").filter({ hasText: "from 1 to 99" })).toBeVisible();

  // A duplicate in another case is refused by the server, on the field.
  await dialog(page).getByLabel("Code", { exact: true }).fill(`${TAG.toLowerCase()}-active`);
  await dialog(page).getByLabel("Percentage").fill("12");
  await pickDay(page, "End date", 20);
  await dialog(page).getByRole("button", { name: "Create code" }).click();
  await expect(dialog(page).getByRole("alert")).toHaveText("This code already exists");

  const fresh = `${TAG}-NEW`;
  await dialog(page).getByLabel("Code", { exact: true }).fill(`  ${fresh}  `);
  await dialog(page).getByLabel("Minimum subtotal").fill("250000");
  await dialog(page).getByLabel("Redemption limit").fill("40");
  await dialog(page).getByRole("button", { name: "Create code" }).click();
  await expect(page.locator("[data-sonner-toast]").first()).toContainText("Code created");
  await expect(dialog(page)).toHaveCount(0);
  await expect(rows(page).first()).toContainText(fresh); // newest first
  await expect(rows(page).first()).toContainText("0 / 40");
  await expect(rows(page).first()).toContainText("250,000 Toman");
  const [stored] = await q("SELECT code, percentage, min_subtotal_toman, max_redemptions, enabled, created_by FROM discount_codes WHERE code = $1", [fresh]);
  expect(stored).toMatchObject({ code: fresh, percentage: 12, min_subtotal_toman: "250000", max_redemptions: 40, enabled: true });
  expect(stored!.created_by).not.toBeNull();
});

test("Jalali entry in fa: the picked day shows in the Persian calendar and the stored end is that day in Tehran time", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/admin/discounts?q=${TAG}`);
  await page.locator('[data-slot="new-discount"]').first().click();
  await expect(dialog(page)).toBeVisible();
  const code = `${TAG}-FA`;
  await dialog(page).getByLabel("کد", { exact: true }).fill(code);
  await dialog(page).getByLabel("درصد").fill("۱۸");
  await expect(dialog(page).getByLabel("درصد")).toHaveValue("۱۸");
  await pickDay(page, "تاریخ پایان", 9);
  const endButton = dialog(page).locator('[data-slot="date-trigger"][aria-label^="تاریخ پایان"] span').first();
  const jalali = (await endButton.textContent())!.trim();
  expect(jalali).toMatch(/^[۰-۹]+ \S+ ۱۴[۰-۹]{2}$/); // a Jalali date in Persian digits
  await dialog(page).locator('[data-slot="time-input"][aria-label="ساعت پایان"]').fill("۲۳:۳۰");
  await dialog(page).getByRole("button", { name: "ساخت کد" }).click();
  await expect(dialog(page)).toHaveCount(0);
  const [stored] = await q("SELECT starts_at, ends_at FROM discount_codes WHERE code = $1", [code]);
  const ends = new Date(stored!.ends_at as string);
  expect(splitInstant(ends).time).toBe("23:30"); // 23:30 in Tehran, whatever the browser's zone
  expect(new Intl.DateTimeFormat("fa-IR", { calendar: "persian", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Tehran" }).format(ends)).toBe(jalali);
  await expect(rows(page).first()).toContainText("۲۳:۳۰");
  await expect(rows(page).first()).toContainText("۱۸٪");
});

test("edit a used code: usage header, locked code and percentage, limit below usage, and the editable rest", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/discounts?q=${TAG}-USED`);
  await open(page, "USED");
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await expect(dialog(page)).toBeVisible();
  const usage = dialog(page).locator('[data-slot="discount-usage"]');
  await expect(usage).toContainText("Paid");
  await expect(usage).toContainText("1");
  await expect(usage.locator("div").nth(2)).toContainText("48"); // 50 limit minus 2 used
  await expect(dialog(page).getByLabel("Code", { exact: true })).toBeDisabled();
  await expect(dialog(page).getByLabel("Percentage")).toBeDisabled();
  await expect(dialog(page).locator('[data-slot="locked-note"]')).toHaveText("Locked because this code has been used");

  await dialog(page).getByLabel("Redemption limit").fill("1");
  await dialog(page).getByRole("button", { name: "Save changes" }).click();
  await expect(dialog(page).getByRole("alert")).toHaveText("The limit can't be below the current usage (2)");
  await dialog(page).getByLabel("Redemption limit").fill("60");
  await dialog(page).getByLabel("Minimum subtotal").fill("100000");
  await dialog(page).getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator("[data-sonner-toast]").first()).toContainText("Code saved");
  await expect(row(page, "USED")).toContainText("2 / 60");
  await expect(row(page, "USED")).toContainText("100,000 Toman");
  const [stored] = await q("SELECT code, percentage, max_redemptions FROM discount_codes WHERE id = $1", [codeIds.USED]);
  expect(stored).toEqual({ code: `${TAG}-USED`, percentage: 30, max_redemptions: 60 });
});

test("Disable asks first, Enable does not, and Delete exists only for a never-used code, behind a confirm", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/discounts?q=${TAG}`);
  await open(page, "ACTIVE");
  await expect(page.getByRole("menuitem")).toHaveText(["Edit", "Disable", "Delete"]);
  await page.getByRole("menuitem", { name: "Disable" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("Shoppers can no longer apply it. Orders already placed with it keep their discount.");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  expect((await q("SELECT enabled FROM discount_codes WHERE id = $1", [codeIds.ACTIVE]))[0]!.enabled).toBe(true);
  await open(page, "ACTIVE");
  await page.getByRole("menuitem", { name: "Disable" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Disable" }).click();
  await expect(page.locator("[data-sonner-toast]").first()).toContainText("Code disabled");
  await expect(row(page, "ACTIVE").locator('[data-slot="badge"]')).toHaveText("Disabled");

  await open(page, "ACTIVE");
  await expect(page.getByRole("menuitem")).toHaveText(["Edit", "Enable", "Delete"]);
  await page.getByRole("menuitem", { name: "Enable" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0); // no confirm
  await expect(row(page, "ACTIVE").locator('[data-slot="badge"]')).toHaveText("Active");

  // A used code can be disabled but not deleted.
  await open(page, "FULL");
  await expect(page.getByRole("menuitem")).toHaveText(["Edit", "Disable"]);
  await page.keyboard.press("Escape");

  await open(page, "OLD");
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.getByRole("alertdialog")).toContainText(`Delete ${TAG}-OLD?`);
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.locator("[data-sonner-toast]").first()).toContainText("Code deleted");
  await expect(row(page, "OLD")).toHaveCount(0);
  expect(await q("SELECT 1 FROM discount_codes WHERE id = $1", [codeIds.OLD])).toEqual([]);
});

test("a stale edit shows the conflict message and refreshes the list", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/discounts?q=${TAG}-SOON`);
  await open(page, "SOON");
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await expect(dialog(page)).toBeVisible();
  await q("UPDATE discount_codes SET percentage = 16, updated_at = now() WHERE id = $1", [codeIds.SOON]); // another admin saved first
  await dialog(page).getByLabel("Percentage").fill("17");
  await dialog(page).getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator("[data-sonner-toast]").first()).toContainText("changed by someone else");
  await expect(row(page, "SOON")).toContainText("16%");
  expect((await q("SELECT percentage FROM discount_codes WHERE id = $1", [codeIds.SOON]))[0]!.percentage).toBe(16);
});

test("the states: loading, none yet, no results and the load error with Retry", async ({ page }) => {
  await admin.signIn(page);
  const empty = { items: [], total: 0, page: 1, pageSize: 20 };
  await page.route(/\/api\/v1\/admin\/discounts(\?.*)?$/, (route) => route.fulfill({ json: empty }));
  await gotoHydrated(page, "/en/admin/discounts");
  await expect(page.getByText("No discount codes yet")).toBeVisible();
  await expect(page.locator('[data-slot="new-discount"]')).toBeVisible();
  await gotoHydrated(page, "/en/admin/discounts?q=zzz");
  await expect(page.getByText("No codes match")).toBeVisible();
  await page.unrouteAll();

  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/api\/v1\/admin\/discounts(\?.*)?$/, async (route) => {
    await gate;
    await route.continue();
  });
  await gotoHydrated(page, "/en/admin/discounts");
  await expect(page.locator('[data-slot="list-loading"]')).toBeVisible();
  release();
  await expect(rows(page).first()).toBeVisible();
  await page.unrouteAll();

  let fail = true;
  await page.route(/\/api\/v1\/admin\/discounts(\?.*)?$/, (route) => (fail ? route.fulfill({ status: 500, json: { statusCode: 500, data: { code: "internal_error" } } }) : route.continue()));
  await gotoHydrated(page, "/en/admin/discounts");
  await expect(page.getByRole("alert").filter({ hasText: "Discount codes could not be loaded." })).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(rows(page).first()).toBeVisible();
});

test("the page answers the admin 404 without manage-discounts, and the API refuses the same admin", async ({ page, request }) => {
  expect((await request.get("/api/v1/admin/discounts")).status()).toBe(401);
  await outsider.signIn(page);
  expect((await page.goto("/en/admin/discounts"))?.status()).toBe(404);
  expect(await page.evaluate(async () => (await fetch("/api/v1/admin/discounts")).status)).toBe(403);
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the list, both dialogs and a confirm pass axe`, async ({ page }) => {
        test.setTimeout(120_000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await admin.signIn(page);
        const scan = async (name: string) => {
          await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
          expect(await page.evaluate(() => document.documentElement.classList.contains("dark")), `${name} scheme`).toBe(scheme === "dark");
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name} page overflow`).toBeLessThanOrEqual(0);
          const results = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
          expect(results.violations.map((v) => `${name} — ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
        };
        await gotoHydrated(page, `${locale === "en" ? "/en" : ""}/admin/discounts?q=${TAG}`);
        await expect(rows(page).first()).toBeVisible();
        await scan("list");
        // The create dialog with its errors.
        await page.locator('[data-slot="new-discount"]').first().click();
        await expect(dialog(page)).toBeVisible();
        await dialog(page).locator('button[type="submit"]').click();
        await expect(dialog(page).locator('[role="alert"]').first()).toBeVisible();
        await scan("create dialog with errors");
        await page.keyboard.press("Escape");
        // The edit dialog of a used code (locked fields, usage header).
        await rows(page).filter({ hasText: `${TAG}-USED` }).getByRole("button").click();
        await page.getByRole("menuitem").first().click();
        await expect(dialog(page).locator('[data-slot="locked-note"]')).toBeVisible();
        await scan("edit dialog of a used code");
        await page.keyboard.press("Escape");
        // A confirm.
        await rows(page).filter({ hasText: `${TAG}-SOON` }).getByRole("button").click();
        await page.getByRole("menuitem").nth(1).click();
        await expect(page.getByRole("alertdialog")).toBeVisible();
        await scan("disable confirm");
      });
    }
  }
}
