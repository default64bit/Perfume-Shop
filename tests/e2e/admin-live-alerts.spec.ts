import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The live inbox's alerts through the real server (issue #436; admin-notifications spec "Live inbox"): the toast copy in
// Persian and English (one item with Open, three with View all), no toast on the Notifications page, the bell ring and
// its absence under prefers-reduced-motion, one chime per batch, and no repeat for a second tab. A new item is inserted
// by SQL while the page is open; the 20-second poll finds it, so each test waits up to one poll plus a margin.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial", timeout: 120_000 });

const PHONE = "+989125550436";
const POLL_WAIT = 45_000;
let admin: AdminAccount;
let pool: pg.Pool;
const created: string[] = [];

const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];
const toast = (page: Page) => page.locator("[data-sonner-toast]");

/** Stubs Web Audio so a test can count the chimes: a running context whose oscillators are tallied. */
async function stubAudio(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __tones: number; AudioContext: unknown };
    w.__tones = 0;
    const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} });
    w.AudioContext = class {
      state = "running";
      currentTime = 0;
      destination = {};
      resume() {
        return Promise.resolve();
      }
      createOscillator() {
        w.__tones++;
        const node: Record<string, unknown> = { type: "sine", frequency: param(), start() {}, stop() {} };
        node.connect = (next: unknown) => next;
        return node;
      }
      createGain() {
        return { gain: param(), connect: (next: unknown) => next };
      }
    };
  });
}
const tones = (page: Page) => page.evaluate(() => (window as unknown as { __tones: number }).__tones);

/** A waiting-order item, as settlement creates it; the tokens are order number and amount. */
async function addItems(count: number) {
  const ids: string[] = [];
  for (let n = 0; n < count; n++) {
    const orderId = crypto.randomUUID();
    const rows = await q(
      `INSERT INTO notifications (type, required_permission, source_entity_type, source_entity_id, tokens, dedupe_key)
       VALUES ('order.awaiting_processing', 'manage-order-fulfillment', 'order', $1, ARRAY[$2, '100000'], $3) RETURNING id`,
      [orderId, `${9000436 + n}`, `e2e-alerts:${crypto.randomUUID()}`],
    );
    created.push(rows[0]!.id as string);
    ids.push(orderId);
  }
  return ids;
}

test.beforeAll(async () => {
  admin = await createAdminAccount(PHONE, { permissions: ["view-orders", "manage-order-fulfillment"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
});
test.afterAll(async () => {
  await q("DELETE FROM notifications WHERE id = ANY($1)", [created]).catch(() => undefined);
  await pool?.end();
  await admin?.cleanup();
});

test("en: one new item shows one toast with its title, Open marks it read and navigates; the chime plays once", async ({ page }) => {
  await stubAudio(page);
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expect(page.locator("[data-slot='inbox-bell-button']")).toHaveAttribute("aria-label", /.+/);
  const [orderId] = await addItems(1);

  await expect(toast(page)).toHaveCount(1, { timeout: POLL_WAIT });
  await expect(toast(page)).toContainText("Order 9000436 is paid and waiting to be processed");
  await expect(toast(page).getByRole("button", { name: "Open" })).toBeVisible();
  await expect(toast(page).getByRole("button", { name: /close/i })).toBeVisible();
  expect(await tones(page)).toBe(2); // one two-tone chime

  const marked = page.waitForRequest((request) => request.method() === "POST" && /\/api\/v1\/admin\/notifications\/[0-9a-f-]+\/read$/.test(request.url()));
  await toast(page).getByRole("button", { name: "Open" }).click();
  await marked;
  await expect(page).toHaveURL(new RegExp(`/en/admin/orders/${orderId}`));
});

test("fa: three new items show one summary toast with View all, in Persian digits", async ({ page }) => {
  await stubAudio(page);
  await admin.signIn(page);
  await gotoHydrated(page, "/admin");
  await expect(page.locator("[data-slot='inbox-bell-button']")).toHaveAttribute("aria-label", /.+/);
  await addItems(3);

  await expect(toast(page)).toHaveCount(1, { timeout: POLL_WAIT });
  await expect(toast(page)).toContainText("۳ اعلان جدید");
  await toast(page).getByRole("button", { name: "مشاهدهٔ همه" }).click();
  await expect(page).toHaveURL(/\/admin\/notifications$/);
  expect(await tones(page)).toBe(2); // one chime for the batch
});

test("a second tab of the same browser does not alert again", async ({ page, context }) => {
  await stubAudio(page);
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  const second = await context.newPage();
  await stubAudio(second);
  await gotoHydrated(second, "/en/admin");
  await expect(second.locator("[data-slot='inbox-bell-button']")).toHaveAttribute("aria-label", /.+/);
  await expect(page.locator("[data-slot='inbox-bell-button']")).toHaveAttribute("aria-label", /.+/);
  await addItems(1);

  // Whichever tab polls first alerts; the other finds the shared marker advanced.
  await expect.poll(async () => (await toast(page).count()) + (await toast(second).count()), { timeout: POLL_WAIT }).toBeGreaterThan(0);
  expect((await toast(page).count()) + (await toast(second).count())).toBe(1);
  await page.waitForTimeout(25_000); // a full further poll in both tabs (the toast has closed by now; the chimes are the record)
  expect((await tones(page)) + (await tones(second))).toBe(2);
  await second.close();
});

test("on the Notifications page: no toast, but the bell rings and the chime plays", async ({ page }) => {
  await stubAudio(page);
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/notifications");
  await expect(page.locator("[data-slot='inbox-bell-button']")).toHaveAttribute("aria-label", /.+/);
  await addItems(1);

  await expect(page.locator("[data-slot='inbox-bell-button'] svg")).toHaveAttribute("data-ringing", "true", { timeout: POLL_WAIT });
  await expect(page.locator("[data-slot='inbox-bell-button'] svg")).toHaveAttribute("data-ringing", "false", { timeout: 5_000 }); // about a second
  expect(await toast(page).count()).toBe(0);
  expect(await tones(page)).toBe(2);
});

test("with prefers-reduced-motion the bell does not ring or pop, and the toast still shows", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await stubAudio(page);
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expect(page.locator("[data-slot='inbox-bell-button']")).toHaveAttribute("aria-label", /.+/);
  await addItems(1);

  await expect(toast(page)).toHaveCount(1, { timeout: POLL_WAIT });
  const bell = page.locator("[data-slot='inbox-bell-button']");
  await expect(bell.locator("svg")).toHaveAttribute("data-ringing", "false");
  const running = await bell.evaluate((el) => el.getAnimations({ subtree: true }).filter((animation) => (animation as CSSAnimation).animationName?.startsWith("admin-")).length);
  expect(running).toBe(0);
  await expect(bell).toHaveAttribute("aria-label", /unread/); // the badge still updates
});

test("with the sound switched off on this device, no chime plays but the toast does", async ({ page }) => {
  await stubAudio(page);
  await page.addInitScript(() => localStorage.setItem("peyda-admin:sound", "false"));
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expect(page.locator("[data-slot='inbox-bell-button']")).toHaveAttribute("aria-label", /.+/);
  await addItems(1);

  await expect(toast(page)).toHaveCount(1, { timeout: POLL_WAIT });
  expect(await tones(page)).toBe(0);
});
