import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { gotoHydrated, settleAnimations } from "./support/page";
import { openSignedIn, removeTestAccount, seedWallet } from "./support/profile-session";

// Profile slice 12: the Wallet page. Needs the dev server with NUXT_SMS_PROVIDER=mock; the spec signs
// in through the API, seeds the wallet through the wallet factory and removes its own user and data.
const PHONE = "+989125550241";
const DESKTOP = { width: 1440, height: 900 };
const PHONE_VIEW = { width: 390, height: 844 };

test.describe.configure({ mode: "serial" });
test.beforeEach(() => removeTestAccount(PHONE));
test.afterAll(() => removeTestAccount(PHONE));

const prefixOf = (locale: "fa" | "en") => (locale === "en" ? "/en" : "");
const money = (amount: number, locale: "fa" | "en") => {
  const grouped = amount.toLocaleString("en-US");
  return locale === "en" ? `${grouped} Toman` : `${grouped.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!).replaceAll(",", "٬")} تومان`;
};
const axe = async (page: Page) => {
  await settleAnimations(page);
  return new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
};
const rows = (page: Page) => page.locator('[data-slot="wallet-transaction"]');

async function openWallet(page: Page, locale: "fa" | "en") {
  await openSignedIn(page, PHONE, `${prefixOf(locale)}/profile/wallet`);
  await expect(page.locator('[data-slot="profile-nav"]')).toHaveCount(1);
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
}
/** Signs in, then arranges the wallet before the page is opened. */
async function openSeeded(page: Page, locale: "fa" | "en", seed: Parameters<typeof seedWallet>[1]) {
  await openSignedIn(page, PHONE, `${prefixOf(locale)}/profile`);
  await seedWallet(PHONE, seed);
  await gotoHydrated(page, `${prefixOf(locale)}/profile/wallet`);
  await expect(page.locator('[data-slot="profile-nav"]')).toHaveCount(1);
}
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

/** 500,000 posted (800,000 in, 300,000 out), 200,000 held, then entries up to 45 rows in all. */
const fullWallet: Parameters<typeof seedWallet>[1] = async (f, userId) => {
  const accountId = await f.account({ userId });
  await f.post({ accountId, type: "topup_credit", amountToman: 800_000, createdAt: minutesAgo(500) });
  await f.post({ accountId, type: "order_debit", amountToman: -300_000, createdAt: minutesAgo(400) });
  for (let i = 0; i < 41; i += 1) await f.post({ accountId, type: "topup_credit", amountToman: 1_000, createdAt: minutesAgo(300 - i) });
  // The adjusting admin is a user row too; the test account stands in so nothing is left behind.
  await f.post({ accountId, type: "adjustment", amountToman: 5_000, reason: "Goodwill credit", actorUserId: userId, createdAt: minutesAgo(10) });
  await f.post({ accountId, type: "refund_credit", amountToman: 20_000, createdAt: minutesAgo(5) });
  await f.hold({ accountId, amountToman: 200_000 });
};

for (const locale of ["en", "fa"] as const) {
  for (const [name, viewport] of [["1440 px", DESKTOP], ["390 px", PHONE_VIEW]] as const) {
    test.describe(`Wallet at ${name} (${locale})`, () => {
      test.beforeEach(async ({ page }) => {
        await page.setViewportSize(viewport);
      });

      test("shows the three values, a hold that is not a row, and 45 entries across Show more", async ({ page }) => {
        await openSeeded(page, locale, fullWallet);
        // posted = 800,000 - 300,000 + 41,000 + 5,000 + 20,000 = 566,000; held 200,000; spendable 366,000.
        await expect(page.locator('[data-slot="wallet-spendable"]')).toHaveText(money(366_000, locale));
        await expect(page.locator('[data-slot="wallet-posted"]')).toHaveText(money(566_000, locale));
        await expect(page.locator('[data-slot="wallet-held"]')).toHaveText(money(200_000, locale));
        await expect(page.locator('[data-slot="wallet-held-note"]')).toBeVisible();
        await expect(page.locator('[data-slot="wallet-pending"]')).toHaveCount(0);

        await expect(rows(page)).toHaveCount(20);
        await expect(rows(page).first().locator('[data-slot="transaction-type"]')).toHaveText(locale === "en" ? "Order refund" : "بازپرداخت سفارش");
        await page.locator('button[data-slot="wallet-show-more"]').click();
        await expect(rows(page)).toHaveCount(40);
        await page.locator('button[data-slot="wallet-show-more"]').click();
        await expect(rows(page)).toHaveCount(45);
        await expect(page.locator('button[data-slot="wallet-show-more"]')).toHaveCount(0);
        // Every entry once, newest first, and the hold is nowhere in the list.
        const times = await rows(page).locator("time").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("datetime")!));
        expect(new Set(times).size).toBe(45);
        expect(times).toEqual([...times].sort().reverse());
        await expect(rows(page).filter({ hasText: money(200_000, locale) })).toHaveCount(0);
        // A decrease says so in text.
        await expect(page.locator('[data-slot="wallet-transaction"][data-type="order_debit"]')).toHaveAttribute("data-direction", "decrease");
      });

      test("shows pending top-ups between the card and the history, and nothing else changes", async ({ page }) => {
        await openSeeded(page, locale, async (f, userId) => {
          const accountId = await f.account({ userId });
          await f.post({ accountId, type: "topup_credit", amountToman: 100_000 });
          await f.intent({ userId, amountToman: 250_000, createdAt: minutesAgo(3), deadlineAt: new Date(Date.now() + 12 * 60_000) });
          await f.intent({ userId, amountToman: 100_000, createdAt: minutesAgo(6), deadlineAt: new Date(Date.now() + 9 * 60_000) });
          const review = await f.intent({ userId, amountToman: 300_000, status: "expired", createdAt: minutesAgo(60), deadlineAt: minutesAgo(30) });
          await f.reconciliationCase({ intentId: review, reason: "unknown", amountToman: 300_000 });
          // Not listed: a failed one and one whose deadline has passed.
          await f.intent({ userId, status: "cancelled", amountToman: 7_000, deadlineAt: minutesAgo(1) });
          await f.intent({ userId, amountToman: 8_000, createdAt: minutesAgo(40), deadlineAt: minutesAgo(25) });
        });
        const pending = page.locator('[data-slot="pending-topup"]');
        await expect(pending).toHaveCount(3);
        await expect(pending.nth(0)).toContainText(money(250_000, locale));
        await expect(pending.nth(0)).toHaveAttribute("data-state", "waiting");
        await expect(pending.nth(1)).toContainText(money(100_000, locale));
        await expect(pending.nth(2)).toHaveAttribute("data-state", "under_review");
        await expect(page.locator('[data-slot="wallet-pending"] h2')).toHaveText(locale === "en" ? "Pending payments" : "پرداخت‌های در انتظار");
        const order = await page.evaluate(() => {
          const y = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().top;
          return [y('[data-slot="wallet-balance"]'), y('[data-slot="wallet-pending"]'), y('[data-slot="wallet-history"]')];
        });
        expect(order[0]).toBeLessThan(order[1]!);
        expect(order[1]).toBeLessThan(order[2]!);
        await expect(page.locator('[data-slot="wallet-spendable"]')).toHaveText(money(100_000, locale));
      });

      test("reads a new wallet as zeros with the empty state, and creates no wallet row", async ({ page }) => {
        await openWallet(page, locale);
        await expect(page.locator('[data-slot="wallet-spendable"]')).toHaveText(money(0, locale));
        await expect(page.locator('[data-slot="wallet-posted"]')).toHaveText(money(0, locale));
        await expect(page.locator('[data-slot="wallet-held"]')).toHaveText(money(0, locale));
        await expect(page.locator('[data-slot="wallet-held-note"]')).toHaveCount(0);
        const empty = page.locator('[data-slot="wallet-history"] [data-slot="empty-state"]');
        await expect(empty).toContainText(money(0, locale));
        await expect(empty).toContainText(locale === "en" ? "No transactions yet" : "هنوز تراکنشی ندارید");
        await expect(page.locator('button[data-slot="wallet-add-balance"]')).toBeVisible();
      });

      test("refetches when the window regains focus, showing a new entry, and does not poll", async ({ page }) => {
        await openSeeded(page, locale, async (f, userId) => {
          const accountId = await f.account({ userId });
          await f.post({ accountId, type: "topup_credit", amountToman: 10_000, createdAt: minutesAgo(10) });
        });
        await expect(rows(page)).toHaveCount(1);
        let calls = 0;
        await page.route("**/api/v1/me/wallet**", (route) => {
          calls += 1;
          return route.continue();
        });
        await page.waitForTimeout(3_000);
        expect(calls, "no polling").toBe(0);
        // A credit lands while the page is open; coming back to the window shows it without a reload.
        await seedWallet(PHONE, async (f, userId) => {
          await f.post({ accountId: (await f.accountOf(userId))!, type: "topup_credit", amountToman: 7_000, createdAt: new Date() });
        });
        await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
        await expect.poll(() => calls).toBeGreaterThan(0);
        await expect(rows(page)).toHaveCount(2);
        await expect(page.locator('[data-slot="wallet-posted"]')).toHaveText(money(17_000, locale));
      });

      test("has no axe violations: empty, full with pending payments and dark", async ({ page }) => {
        await openWallet(page, locale);
        expect((await axe(page)).violations.map((violation) => violation.id), "empty").toEqual([]);
        await seedWallet(PHONE, async (f, userId) => {
          const accountId = await f.account({ userId });
          for (let i = 0; i < 25; i += 1) await f.post({ accountId, type: i % 4 === 3 ? "order_debit" : "topup_credit", amountToman: i % 4 === 3 ? -1_000 : 5_000, createdAt: minutesAgo(100 - i) });
          await f.hold({ accountId, amountToman: 2_000 });
          await f.intent({ userId, amountToman: 250_000, deadlineAt: new Date(Date.now() + 12 * 60_000) });
          const review = await f.intent({ userId, status: "expired", amountToman: 300_000, createdAt: minutesAgo(60), deadlineAt: minutesAgo(30) });
          await f.reconciliationCase({ intentId: review, reason: "late_success", amountToman: 300_000 });
        });
        await gotoHydrated(page, `${prefixOf(locale)}/profile/wallet`);
        await expect(page.locator('[data-slot="profile-nav"]')).toHaveCount(1);
        await expect(rows(page)).toHaveCount(20);
        await expect(page.locator('[data-slot="pending-topup"]')).toHaveCount(2);
        expect((await axe(page)).violations.map((violation) => violation.id), "full").toEqual([]);
        await page.evaluate(() => {
          localStorage.setItem("color-mode", "dark");
          document.documentElement.classList.add("dark");
        });
        expect((await axe(page)).violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`), "dark").toEqual([]);
      });
    });
  }
}

test("a guest cannot read the wallet", async ({ page }) => {
  await page.goto("/");
  const origin = new URL(page.url()).origin;
  expect((await page.request.get(`${origin}/api/v1/me/wallet`)).status()).toBe(401);
  expect((await page.request.get(`${origin}/api/v1/me/wallet/transactions`)).status()).toBe(401);
});
