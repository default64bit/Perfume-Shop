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
let viewer: AdminAccount;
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
  viewer = await createAdminAccount("+989125550423", { permissions: ["manage-shop-content", "view-users"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  handlerId = (await pool.query("SELECT id FROM users WHERE phone_e164 = $1", [editor.phone])).rows[0].id;
  await pool.query("UPDATE users SET given_name = 'Hana', family_name = 'Admin' WHERE id = $1", [handlerId]);
});
test.afterAll(async () => {
  await pool?.query("DELETE FROM notifications WHERE dedupe_key LIKE 'e2e-msg:%'");
  await pool?.query("DELETE FROM contact_messages WHERE token_id LIKE 'e2e-token-%'");
  await pool?.end();
  for (const account of [editor, outsider, viewer]) await account?.cleanup();
});
test.beforeEach(async () => {
  counter = 0;
  await pool.query("DELETE FROM notifications WHERE dedupe_key LIKE 'e2e-msg:%' OR type = 'contact.message_waiting'");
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
    await expect(page.locator('[data-slot="about-tab"] #about-excerptFa')).toBeVisible(); // About is the default tab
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
    await expect(page.locator('[data-slot="tab-messages"]')).toHaveAttribute("aria-selected", "true");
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


const sheet = (page: Page) => page.locator('[data-slot="message-sheet"]');
const handledAuditCount = async () => Number((await pool.query("SELECT count(*) FROM admin_audit_events WHERE action = 'contact_message.mark_handled'")).rows[0].count);
/** The inbox item the submit writes, with its real dedupe key. */
const inboxItem = async (id: string) =>
  (await pool.query(
    "INSERT INTO notifications (type, required_permission, source_entity_type, source_entity_id, tokens, dedupe_key) VALUES ('contact.message_waiting', 'manage-shop-content', 'contact_message', $1, ARRAY[]::text[], $2) RETURNING id",
    [id, `attention:contact-message:${id}`],
  )).rows[0].id as string;

test.describe("the message Sheet and Mark as handled", () => {
  test("a click on a row opens the whole message: name, tel link, text as text, time, language, note; Escape closes and returns focus", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const id = await message({ givenName: "Sara", familyName: "Noor", phone: "+989125550931", body: "Line one\nLine two <b>bold?</b>", minute: 1 });
    await editor.signIn(page);
    await open(page);
    await rows(page).first().locator("td").nth(1).click();
    await expect(page).toHaveURL(new RegExp(`message=${id}`));
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page).locator('[data-slot="message-name"]')).toHaveText("Sara Noor");
    const phone = sheet(page).locator('[data-slot="message-phone"]');
    await expect(phone).toHaveText("0912 555 0931");
    await expect(phone).toHaveAttribute("href", "tel:+989125550931");
    await expect(phone).toHaveAttribute("dir", "ltr");
    const body = sheet(page).locator('[data-slot="message-body"]');
    await expect(body).toHaveText("Line one\nLine two <b>bold?</b>");
    await expect(body).toHaveCSS("white-space", "pre-wrap");
    await expect(body.locator("b")).toHaveCount(0);
    await expect(sheet(page)).toContainText(/1 Sep\w* 2026, 13:3\d/);
    await expect(sheet(page).locator('[data-slot="message-language"]')).toHaveText("English");
    await expect(sheet(page).locator('[data-slot="message-retention-note"]')).toHaveText("Personal details are removed 180 days after a message is handled.");
    await expect(sheet(page).locator('[data-slot="message-handled"]')).toHaveCount(0);
    await sheet(page).locator('[data-slot="message-copy"]').click();
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Phone number copied." })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("09125550931");
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(page).not.toHaveURL(/message=/);
    await expect(page.locator(`[data-message-open="${id}"]`)).toBeFocused();
  });

  test("the Sheet comes from the inline-end side and is full width on a phone", async ({ page }) => {
    await message();
    await editor.signIn(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page);
    await rows(page).first().locator("button").first().click();
    await expect(sheet(page)).toBeVisible();
    await expect.poll(async () => (await sheet(page).boundingBox())!.x + (await sheet(page).boundingBox())!.width).toBeGreaterThan(1270);
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 390, height: 844 });
    await rows(page).first().locator("button").first().click();
    const viewportWidth = await page.evaluate(() => document.documentElement.clientWidth);
    await expect.poll(async () => (await sheet(page).boundingBox())!.width).toBeGreaterThanOrEqual(viewportWidth - 12);
  });

  test("Persian: the Sheet is mirrored with Persian digits and the Persian language label", async ({ page }) => {
    await message({ phone: "+989125550931" });
    await editor.signIn(page);
    await open(page, "/admin/shop-content?tab=messages");
    await rows(page).first().locator("button").first().click();
    await expect(sheet(page).locator('[data-slot="message-phone"]')).toHaveText("۰۹۱۲ ۵۵۵ ۰۹۳۱");
    await expect(sheet(page).locator('[data-slot="message-language"]')).toHaveText("انگلیسی");
  });

  test("Mark as handled asks first; Cancel keeps it new; Confirm moves it to Handled, audits once and updates the badge", async ({ page }) => {
    const id = await message({ givenName: "Zed", body: "please call" });
    await message({ givenName: "Other" });
    const before = await handledAuditCount();
    await editor.signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    await expect(page.locator('[data-slot="admin-nav-count"]')).toHaveText("2");
    await panel(page).locator(`[data-message-open="${id}"]`).click();
    await sheet(page).locator('[data-slot="message-handle"]').click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Mark this message as handled? It moves to Handled and leaves every admin's inbox. This can't be undone.");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect((await pool.query("SELECT status FROM contact_messages WHERE id = $1", [id])).rows[0].status).toBe("new");
    expect(await handledAuditCount()).toBe(before);
    await sheet(page).locator('[data-slot="message-handle"]').click();
    await page.getByRole("alertdialog").locator('[data-slot="message-confirm"]').click();
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Message marked as handled." })).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
    await expect(rows(page)).toHaveCount(1);
    await expect(panel(page).getByRole("tab", { name: "New (1)" })).toBeVisible();
    await expect(page.locator('[data-slot="admin-nav-count"]')).toHaveText("1");
    const row = (await pool.query("SELECT status, handled_by, handled_at FROM contact_messages WHERE id = $1", [id])).rows[0];
    expect([row.status, row.handled_by, row.handled_at !== null]).toEqual(["handled", handlerId, true]);
    expect(await handledAuditCount()).toBe(before + 1);
    await panel(page).getByRole("tab", { name: "Handled" }).click();
    await expect(rows(page).first()).toContainText("Zed");
    await expect(rows(page).first()).toContainText("Hana Admin");
  });

  test("handling resolves the inbox item for everyone without changing any read state", async ({ page }) => {
    const id = await message();
    const itemId = await inboxItem(id);
    await pool.query("INSERT INTO admin_notification_reads (notification_id, admin_user_id) VALUES ($1, $2)", [itemId, handlerId]);
    const reads = async () => (await pool.query("SELECT admin_user_id FROM admin_notification_reads WHERE notification_id = $1", [itemId])).rows;
    const readsBefore = await reads();
    await editor.signIn(page);
    await open(page, `${PATH}&message=${id}`);
    await expect(sheet(page)).toBeVisible();
    expect((await pool.query("SELECT resolved_at FROM notifications WHERE id = $1", [itemId])).rows[0].resolved_at).toBeNull();
    expect(await reads()).toEqual(readsBefore); // opening it reads nothing
    await sheet(page).locator('[data-slot="message-handle"]').click();
    await page.getByRole("alertdialog").locator('[data-slot="message-confirm"]').click();
    await expect(sheet(page)).toHaveCount(0);
    expect((await pool.query("SELECT resolved_at FROM notifications WHERE id = $1", [itemId])).rows[0].resolved_at).not.toBeNull();
    expect(await reads()).toEqual(readsBefore);
  });

  test("a handled message shows who handled it and when, and has no action", async ({ page }) => {
    const id = await message({ handledMinute: 30 });
    await editor.signIn(page);
    await open(page, `${PATH}&status=handled&message=${id}`);
    await expect(sheet(page).locator('[data-slot="message-handled"]')).toContainText("Hana Admin");
    await expect(sheet(page).locator('[data-slot="message-handled"]')).toContainText(/1 Sep\w* 2026, 14:\d\d/);
    await expect(sheet(page).locator('[data-slot="message-footer"]')).toHaveCount(0);
  });

  test("a purged message shows only its metadata and when the details were removed, with no action", async ({ page }) => {
    const id = await message({ purged: true });
    await editor.signIn(page);
    await open(page, `${PATH}&message=${id}`);
    await expect(sheet(page).locator('[data-slot="message-purged"]')).toHaveText(/Personal details removed on 1 Sep\w* 2026/);
    await expect(sheet(page).locator('[data-slot="message-name"]')).toHaveCount(0);
    await expect(sheet(page).locator('[data-slot="message-phone"]')).toHaveCount(0);
    await expect(sheet(page).locator('[data-slot="message-body"]')).toHaveCount(0);
    await expect(sheet(page).locator('[data-slot="message-language"]')).toBeVisible();
    await expect(sheet(page).locator('[data-slot="message-footer"]')).toHaveCount(0);
  });

  test("a deep link to a handled message switches the list to Handled; one to a new message stays on New", async ({ page }) => {
    const done = await message({ handledMinute: 5, givenName: "Done" });
    const waiting = await message({ givenName: "Waiting" });
    await editor.signIn(page);
    await open(page, `${PATH}&message=${done}`);
    await expect(panel(page).locator('[data-slot="messages-tab-handled"]')).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(/status=handled/);
    await expect(sheet(page)).toBeVisible();
    await expect(rows(page).first()).toContainText("Done");
    await page.keyboard.press("Escape");
    await open(page, `${PATH}&message=${waiting}`);
    await expect(panel(page).locator('[data-slot="messages-tab-new"]')).toHaveAttribute("aria-selected", "true");
    await expect(sheet(page)).toBeVisible();
  });

  test("the inbox link for a new message opens it", async ({ page }) => {
    const id = await message({ givenName: "FromInbox" });
    await editor.signIn(page);
    await open(page, `/en${attentionLink("contact.message_waiting", { messageId: id })}`);
    await expect(sheet(page).locator('[data-slot="message-name"]')).toContainText("FromInbox");
  });

  test("an unknown message shows its own state; a slow one shows its own skeleton", async ({ page }) => {
    await editor.signIn(page);
    await open(page, `${PATH}&message=${crypto.randomUUID()}`);
    await expect(sheet(page).locator('[data-slot="message-missing"]')).toHaveText("This message no longer exists");
    const id = await message();
    await page.route(`**${API}/${id}`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await route.continue();
    });
    await page.goto(`${PATH}&message=${id}`);
    await expect(sheet(page).locator('[data-slot="message-loading"]')).toBeVisible();
    await expect(sheet(page).locator('[data-slot="message-name"]')).toBeVisible();
  });

  test("a failed load shows an error with Retry", async ({ page }) => {
    const id = await message();
    await editor.signIn(page);
    await page.route(`**${API}/${id}`, (route) => route.abort("failed"));
    await gotoHydrated(page, `${PATH}&message=${id}`);
    await expect(sheet(page).locator('[data-slot="message-error"]')).toBeVisible();
    await page.unroute(`**${API}/${id}`);
    await sheet(page).locator('[data-slot="message-error"]').getByRole("button", { name: "Try again" }).click();
    await expect(sheet(page).locator('[data-slot="message-name"]')).toBeVisible();
  });

  test("a signed-in sender links to the user page only for a viewer who may open it", async ({ page }) => {
    const id = await message({ signedIn: true });
    await editor.signIn(page);
    await open(page, `${PATH}&message=${id}`);
    await expect(sheet(page).locator('[data-slot="message-signed-in"]')).toContainText("Signed-in customer");
    await expect(sheet(page).locator('[data-slot="message-user-link"]')).toHaveCount(0);
    await viewer.signIn(page);
    await open(page, `${PATH}&message=${id}`);
    const userId = (await pool.query("SELECT user_id FROM contact_messages WHERE id = $1", [id])).rows[0].user_id;
    await expect(sheet(page).locator('[data-slot="message-user-link"]')).toHaveAttribute("href", `/en/admin/users/${userId}`);
  });

  test("the API: 401 and 403 with private no-store, 404 for an unknown or malformed id, and a repeat handle audits once", async ({ page, request }) => {
    const id = await message();
    for (const [method, path] of [["get", `${API}/${id}`], ["post", `${API}/${id}/handle`]] as const) {
      const guest = await request.fetch(`${origin()}${path}`, { method, headers: { "sec-fetch-site": "same-origin" } });
      expect([guest.status(), guest.headers()["cache-control"]]).toEqual([401, "private, no-store"]);
    }
    await outsider.signIn(page);
    await gotoHydrated(page, "/en");
    const same = { "sec-fetch-site": "same-origin" };
    expect((await page.request.get(`${origin()}${API}/${id}`)).status()).toBe(403);
    expect((await page.request.post(`${origin()}${API}/${id}/handle`, { headers: same })).status()).toBe(403);
    expect((await pool.query("SELECT status FROM contact_messages WHERE id = $1", [id])).rows[0].status).toBe("new");
    await editor.signIn(page);
    await gotoHydrated(page, "/en");
    expect((await page.request.get(`${origin()}${API}/${crypto.randomUUID()}`)).status()).toBe(404);
    expect((await page.request.get(`${origin()}${API}/not-an-id`)).status()).toBe(404);
    expect((await page.request.post(`${origin()}${API}/${crypto.randomUUID()}/handle`, { headers: same })).status()).toBe(404);
    const before = await handledAuditCount();
    const first = await page.request.post(`${origin()}${API}/${id}/handle`, { headers: same });
    const second = await page.request.post(`${origin()}${API}/${id}/handle`, { headers: same });
    expect([first.status(), second.status()]).toEqual([200, 200]);
    expect(await second.json()).toEqual(await first.json());
    expect(first.headers()["cache-control"]).toBe("private, no-store");
    expect(await handledAuditCount()).toBe(before + 1);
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
        const first = (await pool.query("SELECT id FROM contact_messages WHERE status = 'new' ORDER BY created_at LIMIT 1")).rows[0].id;
        await open(page, `${prefix}/admin/shop-content?tab=messages&message=${first}`);
        await expect(sheet(page).locator('[data-slot="message-name"]')).toBeVisible();
        await scan("sheet");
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
