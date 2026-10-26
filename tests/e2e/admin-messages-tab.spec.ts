import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { attentionLink } from "../../shared/constants/notification-catalog";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The admin Shop content page's Messages tab through the real server (admin-shop-content spec "Messages tab"): the
// guard and the private API, the list with its columns and order, the New and Handled tabs, the search, Previous and
// Next, the URL state, the menu badge, the inbox link, the load states, and axe in both locales, both colour schemes
// and two screen sizes. Opening a message has its own slice. Needs DATABASE_URL.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial", timeout: 90_000 });

let editor: AdminAccount;
let outsider: AdminAccount;
let pool: pg.Pool;
let handlerId: string;

const origin = () => new URL(process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000").origin;
const API = "/api/v1/admin/shop-content/messages";
const PATH = "/en/admin/shop-content?tab=messages";
const BASE = new Date("2026-09-01T10:00:00.000Z").getTime();
const MINUTE = 60 * 1000;

let counter = 0;
interface Seed {
  givenName?: string;
  familyName?: string;
  phone?: string;
  body?: string;
  minute?: number;
  handledMinute?: number;
  signedIn?: boolean;
  purged?: boolean;
}
const message = async (o: Seed = {}) => {
  counter += 1;
  const handled = o.handledMinute !== undefined;
  const userId = o.signedIn ? (await pool.query("SELECT id FROM users WHERE phone_e164 = $1", [editor.phone])).rows[0].id : null;
  const result = await pool.query(
    `INSERT INTO contact_messages (user_id, given_name, family_name, phone_e164, body, locale, ip_hash, token_id, status, handled_at, handled_by, personal_purged_at, created_at)
     VALUES ($1, $2, $3, $4, $5, 'en', 'ip', $6, $7, $8, $9, $10, $11) RETURNING id`,
    [
      o.purged ? null : userId,
      o.purged ? null : (o.givenName ?? "Mina"),
      o.purged ? null : (o.familyName ?? "Rad"),
      o.purged ? null : (o.phone ?? `+98912555${String(1000 + counter)}`),
      o.purged ? null : (o.body ?? "Where is my order?"),
      `e2e-token-${Date.now()}-${counter}`,
      handled ? "handled" : "new",
      handled ? new Date(BASE + o.handledMinute! * MINUTE) : null,
      handled ? handlerId : null,
      o.purged ? new Date(BASE) : null,
      new Date(BASE + (o.minute ?? counter) * MINUTE),
    ],
  );
  return result.rows[0].id as string;
};

test.beforeAll(async () => {
  editor = await createAdminAccount("+989125550421", { permissions: ["manage-shop-content"] });
  outsider = await createAdminAccount("+989125550422", { permissions: ["view-orders"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  handlerId = (await pool.query("SELECT id FROM users WHERE phone_e164 = $1", [editor.phone])).rows[0].id;
  await pool.query("UPDATE users SET given_name = 'Hana', family_name = 'Admin' WHERE id = $1", [handlerId]);
});
test.afterAll(async () => {
  await pool?.query("DELETE FROM contact_messages WHERE token_id LIKE 'e2e-token-%'");
  await pool?.end();
  for (const account of [editor, outsider]) await account?.cleanup();
});
test.beforeEach(async () => {
  counter = 0;
  await pool.query("DELETE FROM contact_messages");
});

const panel = (page: Page) => page.locator('[data-slot="messages-tab"]');
const rows = (page: Page) => panel(page).locator("tbody tr");
const search = (page: Page) => panel(page).getByRole("searchbox");
const open = async (page: Page, path = PATH) => {
  await gotoHydrated(page, path);
  await expect(page.locator("h1")).toBeVisible();
  await expect(panel(page).locator('[data-slot="messages-loading"]')).toHaveCount(0);
};
const url = (page: Page) => new URL(page.url());

test.describe("guard", () => {
  test("a guest gets 401 and an admin without the key 403 from the list API, always private no-store", async ({ page, request }) => {
    const guest = await request.get(`${origin()}${API}`);
    expect([guest.status(), guest.headers()["cache-control"]]).toEqual([401, "private, no-store"]);
    await outsider.signIn(page);
    await gotoHydrated(page, "/en");
    const denied = await page.request.get(`${origin()}${API}`);
    expect([denied.status(), denied.headers()["cache-control"]]).toEqual([403, "private, no-store"]);
  });

  test("the API validates its query", async ({ page }) => {
    await editor.signIn(page);
    await gotoHydrated(page, "/en");
    for (const query of ["status=all", "page=0", "page=x"]) expect((await page.request.get(`${origin()}${API}?${query}`)).status()).toBe(400);
    const ok = await page.request.get(`${origin()}${API}`);
    expect(ok.status()).toBe(200);
    expect(await ok.json()).toMatchObject({ items: [], page: 1, pageSize: 20, hasNext: false, counts: { new: 0, handled: 0 } });
  });

  test("the nav counts carry the new count only for the permission", async ({ page }) => {
    await message();
    await message({ purged: true });
    await message({ handledMinute: 5 });
    await outsider.signIn(page);
    await gotoHydrated(page, "/en");
    expect(await (await page.request.get(`${origin()}/api/v1/admin/nav-counts`)).json()).not.toHaveProperty("newContactMessages");
    await editor.signIn(page);
    await gotoHydrated(page, "/en");
    expect(await (await page.request.get(`${origin()}/api/v1/admin/nav-counts`)).json()).toMatchObject({ newContactMessages: 1 });
  });
});

test.describe("the tab and the list", () => {
  test("opens from the Messages tab, with New first and its count in the label", async ({ page }) => {
    await message();
    await message();
    await message({ handledMinute: 9 });
    await editor.signIn(page);
    await gotoHydrated(page, "/en/admin/shop-content");
    await expect(page.locator("#contact-email")).toBeVisible();
    await page.getByRole("tab", { name: "Messages" }).click();
    await expect(page).toHaveURL(/tab=messages/);
    await expect(panel(page).getByRole("tab", { name: "New (2)" })).toHaveAttribute("aria-selected", "true");
    await expect(panel(page).getByRole("tab", { name: "Handled" })).toBeVisible();
    await expect(rows(page)).toHaveCount(2);
  });

  test("shows sender, excerpt and received time, New oldest first, the phone left to right, and a signed-in badge", async ({ page }) => {
    await message({ givenName: "Zoe", familyName: "Late", body: "second", minute: 20 });
    await message({ givenName: "Sara", familyName: "Noor", phone: "+989125550931", body: "first\nwith a second line", minute: 10, signedIn: true });
    await editor.signIn(page);
    await open(page);
    await expect(panel(page).getByRole("columnheader")).toHaveText(["Sender", "Message", "Received"]);
    const first = rows(page).first();
    await expect(first).toContainText("Sara Noor");
    await expect(first).toContainText("Signed-in customer");
    await expect(first.locator("[dir=ltr]")).toHaveText("0912 555 0931");
    await expect(first).toContainText("first");
    await expect(first).toContainText(/1 Sep\w* 2026, 13:4\d/);
    await expect(rows(page).nth(1)).toContainText("Zoe Late");
    await expect(rows(page).nth(1)).not.toContainText("Signed-in customer");
    await expect(panel(page).locator('[data-slot="table-previous"]')).toBeDisabled();
    await expect(panel(page).locator('[data-slot="table-next"]')).toBeDisabled();
    await expect(page.getByRole("combobox")).toHaveCount(0); // no page-size selector
    await expect(panel(page).getByRole("button", { name: /sort/i })).toHaveCount(0);
    await expect(panel(page).getByRole("checkbox")).toHaveCount(0);
  });

  test("Handled shows who handled it and when, the latest first, and a purged row says its details are removed", async ({ page }) => {
    await message({ givenName: "Old", familyName: "One", handledMinute: 30, minute: 1 });
    await message({ givenName: "New", familyName: "One", handledMinute: 90, minute: 2 });
    await message({ purged: true, handledMinute: 60, minute: 3 });
    await editor.signIn(page);
    await open(page, `${PATH}&status=handled`);
    await expect(panel(page).getByRole("tab", { name: "Handled" })).toHaveAttribute("aria-selected", "true");
    await expect(panel(page).getByRole("columnheader")).toHaveText(["Sender", "Message", "Received", "Handled"]);
    await expect(rows(page).nth(0)).toContainText("New One");
    await expect(rows(page).nth(0)).toContainText("Hana Admin");
    await expect(rows(page).nth(1)).toContainText("Personal details removed");
    await expect(rows(page).nth(2)).toContainText("Old One");
    expect(url(page).searchParams.get("status")).toBe("handled");
  });

  test("a purged New row says Personal details removed", async ({ page }) => {
    await message({ purged: true });
    await editor.signIn(page);
    await open(page);
    await expect(rows(page).first()).toContainText("Personal details removed");
  });

  test("Persian: Persian digits and the New count in Persian digits", async ({ page }) => {
    await message({ phone: "+989125550931" });
    await editor.signIn(page);
    await open(page, "/admin/shop-content?tab=messages");
    await expect(rows(page).first().locator("[dir=ltr]")).toHaveText("۰۹۱۲ ۵۵۵ ۰۹۳۱");
    await expect(panel(page).locator('[data-slot="messages-tab-new"]')).toContainText("(۱)");
  });

  test("the empty states: nothing waiting, and nothing handled yet", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await expect(panel(page)).toContainText("No messages waiting");
    await panel(page).getByRole("tab", { name: "Handled" }).click();
    await expect(panel(page)).toContainText("No handled messages yet");
    await expect(panel(page).getByRole("tab", { name: "New", exact: false })).toBeVisible();
  });

  test("switching tab changes the status in the URL and starts from page 1", async ({ page }) => {
    for (let n = 0; n < 25; n += 1) await message({ minute: n + 1 });
    await message({ handledMinute: 3 });
    await editor.signIn(page);
    await open(page, `${PATH}&page=2`);
    await panel(page).getByRole("tab", { name: "Handled" }).click();
    await expect(rows(page)).toHaveCount(1);
    expect(url(page).searchParams.get("page")).toBeNull();
    expect(url(page).searchParams.get("status")).toBe("handled");
    await panel(page).getByRole("tab", { name: /^New/ }).click();
    await expect(page).not.toHaveURL(/status=/);
  });
});

test.describe("search", () => {
  test("finds by name and by text after a pause, writes the URL by replacing, and Clear resets", async ({ page }) => {
    await message({ givenName: "Mina", body: "about perfume" });
    await message({ givenName: "Ali", body: "about the parcel" });
    await message({ givenName: "Sara", body: "other" });
    await editor.signIn(page);
    await open(page);
    const historyBefore = await page.evaluate(() => history.length);
    await search(page).fill("parcel");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("Ali");
    expect(url(page).searchParams.get("q")).toBe("parcel");
    expect(await page.evaluate(() => history.length)).toBe(historyBefore);
    await search(page).fill("MINA");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("Mina");
    await panel(page).locator('[data-slot="messages-clear"]').click();
    await expect(rows(page)).toHaveCount(3);
    await expect(search(page)).toHaveValue("");
    expect(url(page).searchParams.get("q")).toBeNull();
  });

  test("debounces: one request after typing stops", async ({ page }) => {
    await message();
    await editor.signIn(page);
    await open(page);
    const calls: string[] = [];
    page.on("request", (request) => request.url().includes(API) && calls.push(request.url()));
    await search(page).pressSequentially("order", { delay: 40 });
    await expect(page).toHaveURL(/q=order/);
    await page.waitForTimeout(500);
    expect(calls.length).toBe(1);
  });

  test("a phone in any spelling is an exact match", async ({ page }) => {
    await message({ givenName: "Mina", phone: "+989125550931" });
    await message({ givenName: "Other", phone: "+989125550932" });
    await editor.signIn(page);
    await open(page);
    await search(page).fill("۰۹۱۲۵۵۵۰۹۳۱");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("Mina");
  });

  test("a search with no result shows the filtered-empty block with Clear", async ({ page }) => {
    await message();
    await editor.signIn(page);
    await open(page, `${PATH}&q=zzz`);
    await expect(search(page)).toHaveValue("zzz");
    await expect(panel(page)).toContainText("No messages match");
    await panel(page).locator("[data-slot=messages-table]").getByRole("button", { name: "Clear" }).click();
    await expect(rows(page)).toHaveCount(1);
  });

  test("changing the search resets the page", async ({ page }) => {
    for (let n = 0; n < 25; n += 1) await message({ body: "match", minute: n + 1 });
    await editor.signIn(page);
    await open(page, `${PATH}&page=2`);
    await search(page).fill("match");
    await expect(page).toHaveURL(/q=match/);
    expect(url(page).searchParams.get("page")).toBeNull();
  });
});

test.describe("pages", () => {
  test("Previous and Next move 20 at a time, in the URL, with no page numbers", async ({ page }) => {
    for (let n = 0; n < 45; n += 1) await message({ minute: n + 1 });
    await editor.signIn(page);
    await open(page);
    await expect(rows(page)).toHaveCount(20);
    await panel(page).locator('[data-slot="table-next"]').click();
    await expect(page).toHaveURL(/page=2/);
    await expect(rows(page)).toHaveCount(20);
    await panel(page).locator('[data-slot="table-next"]').click();
    await expect(page).toHaveURL(/page=3/);
    await expect(rows(page)).toHaveCount(5);
    await expect(panel(page).locator('[data-slot="table-next"]')).toBeDisabled();
    await panel(page).locator('[data-slot="table-previous"]').click();
    await expect(page).toHaveURL(/page=2/);
    await panel(page).locator('[data-slot="table-previous"]').click();
    await expect(page).not.toHaveURL(/page=/);
    await expect(rows(page)).toHaveCount(20);
  });

  test("a page past the end moves to the last page", async ({ page }) => {
    for (let n = 0; n < 25; n += 1) await message({ minute: n + 1 });
    await editor.signIn(page);
    await open(page, `${PATH}&page=9`);
    await expect(page).toHaveURL(/page=2/);
    await expect(rows(page)).toHaveCount(5);
  });

  test("exactly 20 rows is one page", async ({ page }) => {
    for (let n = 0; n < 20; n += 1) await message({ minute: n + 1 });
    await editor.signIn(page);
    await open(page);
    await expect(rows(page)).toHaveCount(20);
    await expect(panel(page).locator('[data-slot="table-next"]')).toBeDisabled();
  });
});

test.describe("the menu badge and the inbox", () => {
  test("the Shop content item shows the count of new, unpurged messages with an accessible name", async ({ page }) => {
    await message();
    await message();
    await message({ purged: true });
    await message({ handledMinute: 4 });
    await editor.signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoHydrated(page, "/en/admin");
    const link = page.getByRole("link", { name: "Shop content, 2 new messages" });
    await expect(link).toBeVisible();
    await expect(page.locator('[data-slot="admin-nav-count"]')).toHaveText("2");
  });

  test("no badge when nothing is waiting", async ({ page }) => {
    await editor.signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoHydrated(page, "/en/admin");
    await expect(page.getByRole("link", { name: /^Shop content$/ })).toBeVisible();
  });

  test("the inbox link for a new message lands on the Messages tab", async ({ page }) => {
    const id = await message({ givenName: "Inbox" });
    const link = attentionLink("contact.message_waiting", { messageId: id });
    expect(link).toBe(`/admin/shop-content?tab=messages&message=${id}`);
    await editor.signIn(page);
    await open(page, `/en${link}`);
    await expect(page.getByRole("tab", { name: "Messages" })).toHaveAttribute("aria-selected", "true");
    await expect(rows(page).first()).toContainText("Inbox");
  });
});

test.describe("load states", () => {
  test("shows skeleton rows while loading", async ({ page }) => {
    await message();
    await editor.signIn(page);
    await page.route(`**${API}**`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await route.continue();
    });
    await gotoHydrated(page, PATH);
    await expect(panel(page).locator('[data-slot="messages-loading"]')).toBeVisible();
    await expect(rows(page)).toHaveCount(1);
  });

  test("an error shows a block with Retry that loads the list", async ({ page }) => {
    await message();
    await editor.signIn(page);
    await page.route(`**${API}**`, (route) => route.abort("failed"));
    await gotoHydrated(page, PATH);
    const error = panel(page).locator('[data-slot="messages-error"]');
    await expect(error).toBeVisible();
    await page.unroute(`**${API}**`);
    await error.getByRole("button", { name: "Try again" }).click();
    await expect(rows(page)).toHaveCount(1);
  });
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the Messages tab passes axe, with rows, empty and filtered`, async ({ page }) => {
        for (let n = 0; n < 22; n += 1) await message({ minute: n + 1, signedIn: n === 0 });
        await message({ purged: true, minute: 50 });
        await message({ handledMinute: 5 });
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await editor.signIn(page);
        const prefix = locale === "en" ? "/en" : "";
        const scan = async (name: string) => {
          await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
          const results = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
          expect(results.violations.map((v) => `${name} — ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
        };
        await open(page, `${prefix}/admin/shop-content?tab=messages`);
        await scan("new");
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await open(page, `${prefix}/admin/shop-content?tab=messages&status=handled`);
        await scan("handled");
        await open(page, `${prefix}/admin/shop-content?tab=messages&q=zzzz`);
        await expect(panel(page).locator("[data-slot=messages-table]")).toBeVisible();
        await scan("filtered");
        await pool.query("DELETE FROM contact_messages");
        await open(page, `${prefix}/admin/shop-content?tab=messages`);
        await scan("empty");
      });
    }
  }
}
