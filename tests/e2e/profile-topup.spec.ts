import AxeBuilder from "@axe-core/playwright";
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { gotoHydrated, settleAnimations } from "./support/page";
import { openSignedIn, removeTestAccount } from "./support/profile-session";

// Profile slice 18: the top-up flow through the dev-only mock gateway (success, NOK, unknown, late,
// replaced link and continue payment). Needs the dev server with NUXT_SMS_PROVIDER=mock and the mock
// payment adapter (the local default); the spec signs in through the API and removes its own data.
const PHONE = "+989125550251";
const DESKTOP = { width: 1440, height: 900 };
const PHONE_VIEW = { width: 390, height: 844 };

test.describe.configure({ mode: "serial" });
test.beforeEach(() => removeTestAccount(PHONE));
test.afterAll(() => removeTestAccount(PHONE));

const prefixOf = (locale: "fa" | "en") => (locale === "en" ? "/en" : "");
const toLocale = (text: string, locale: "fa" | "en") => (locale === "en" ? text : text.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!).replaceAll(",", "٬"));
const money = (amount: number, locale: "fa" | "en") => `${toLocale(amount.toLocaleString("en-US"), locale)} ${locale === "en" ? "Toman" : "تومان"}`;
const axe = async (page: Page) => {
  await settleAnimations(page);
  return new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
};

const notice = (page: Page) => page.locator('[data-slot="wallet-topup-notice"]');
const pendingRows = (page: Page) => page.locator('[data-slot="pending-topup"]');

async function openWallet(page: Page, locale: "fa" | "en") {
  await openSignedIn(page, PHONE, `${prefixOf(locale)}/profile/wallet`);
  await expect(page.locator('[data-slot="wallet-balance"]')).toBeVisible();
}
/** Add balance, type the amount, Continue to payment: ends on the mock gateway's hosted page. */
async function startTopup(page: Page, amount: number, locale: "fa" | "en") {
  await page.locator('[data-slot="wallet-add-balance"]').click();
  const dialog = page.locator('[data-slot="responsive-dialog"]');
  // The first open compiles the dialog on a cold dev server.
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await dialog.locator('input[name="amount"]').pressSequentially(String(amount));
  await expect(dialog.locator('input[name="amount"]')).toHaveValue(toLocale(amount.toLocaleString("en-US"), locale));
  await dialog.locator('[data-slot="wallet-topup-continue"]').click();
  await page.waitForURL(/\/dev\/mock-gateway\/MOCK-/);
}
const gatewayButton = (page: Page, name: string | RegExp) => page.getByRole("button", { name });
/** The test account's newest top-up, read straight from the database. */
async function latestIntent() {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return (await client.query("SELECT i.id, i.status, i.redirect_count, i.deadline_at FROM payment_intents i JOIN users u ON u.id = i.user_id WHERE u.phone_e164 = $1 ORDER BY i.created_at DESC LIMIT 1", [PHONE])).rows[0] as { id: string; status: string; redirect_count: number; deadline_at: Date };
  } finally {
    await client.end();
  }
}
async function pastDeadline(intentId: string) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("UPDATE payment_intents SET deadline_at = now() - interval '1 minute' WHERE id = $1", [intentId]);
  } finally {
    await client.end();
  }
}

for (const locale of ["en", "fa"] as const) {
  for (const [name, viewport] of [["1440 px", DESKTOP], ["390 px", PHONE_VIEW]] as const) {
    test.describe(`Top-up at ${name} (${locale})`, () => {
      test.beforeEach(async ({ page }) => {
        await page.setViewportSize(viewport);
      });

      test("pays through the bank, lands on the wallet with the result once, and the balance and history follow", async ({ page }) => {
        await openWallet(page, locale);
        await expect(pendingRows(page)).toHaveCount(0);
        await startTopup(page, 150_000, locale);
        const authority = page.url().split("/").pop()!;
        await expect(gatewayButton(page, "Pay successfully")).toBeVisible();
        await gatewayButton(page, "Pay successfully").click();

        await page.waitForURL(new RegExp(`${prefixOf(locale)}/profile/wallet$`));
        await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
        await expect(notice(page)).toHaveAttribute("data-outcome", "succeeded");
        await expect(notice(page)).toContainText(money(150_000, locale));
        await expect(page.locator('[data-slot="wallet-spendable"]')).toHaveText(money(150_000, locale));
        await expect(page.locator('[data-slot="wallet-transaction"]')).toHaveCount(1);
        await expect(pendingRows(page)).toHaveCount(0);
        expect(new URL(page.url()).search).toBe("");
        expect((await axe(page)).violations).toEqual([]);

        // A refresh shows no message, and replaying the callback changes nothing.
        await page.reload();
        await expect(page.locator('[data-slot="wallet-balance"]')).toBeVisible();
        await expect(notice(page)).toHaveCount(0);
        await expect(page.locator('[data-slot="wallet-spendable"]')).toHaveText(money(150_000, locale));
        const replay = await page.request.get(`/api/v1/payments/callback/mock?Authority=${authority}&Status=OK`, { maxRedirects: 0 });
        expect(replay.status()).toBe(302);
        await page.reload();
        await expect(page.locator('[data-slot="wallet-spendable"]')).toHaveText(money(150_000, locale));
        await expect(page.locator('[data-slot="wallet-transaction"]')).toHaveCount(1);
      });

      test("shows not completed after a cancelled payment, keeps the top-up waiting, and Continue payment finishes it", async ({ page }) => {
        await openWallet(page, locale);
        await startTopup(page, 80_000, locale);
        await gatewayButton(page, /Cancel at the gateway/).click();

        await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
        await expect(notice(page)).toHaveAttribute("data-outcome", "not_completed");
        await expect(page.locator('[data-slot="wallet-spendable"]')).toHaveText(money(0, locale));
        // The intent is still open for its remaining redirects: it waits, and Continue payment is offered.
        await expect(pendingRows(page)).toHaveCount(1);
        await expect(pendingRows(page).first()).toHaveAttribute("data-state", "waiting");
        const continueButton = pendingRows(page).locator('[data-slot="pending-continue"]');
        await expect(continueButton).toBeVisible();
        await continueButton.click();
        await page.waitForURL(/\/dev\/mock-gateway\/MOCK-/);
        await gatewayButton(page, "Pay successfully").click();

        await expect(notice(page)).toHaveAttribute("data-outcome", "succeeded");
        await expect(page.locator('[data-slot="wallet-spendable"]')).toHaveText(money(80_000, locale));
        await expect(pendingRows(page)).toHaveCount(0);
        expect((await latestIntent()).redirect_count).toBe(2);
      });

      test("says it could not confirm an inconclusive payment, lists it under review and offers no Continue payment", async ({ page }) => {
        await openWallet(page, locale);
        await startTopup(page, 60_000, locale);
        await gatewayButton(page, /inconclusive/).click();

        await expect(notice(page)).toHaveAttribute("data-outcome", "under_review");
        await expect(page.locator('[data-slot="wallet-spendable"]')).toHaveText(money(0, locale));
        await expect(pendingRows(page)).toHaveCount(1);
        await expect(pendingRows(page).first()).toHaveAttribute("data-state", "under_review");
        await expect(pendingRows(page).locator('[data-slot="pending-continue"]')).toHaveCount(0);
        expect((await axe(page)).violations).toEqual([]);
      });

      test("tells the shopper a payment that arrived after the time limit will be reviewed, and credits nothing", async ({ page }) => {
        await openWallet(page, locale);
        await startTopup(page, 70_000, locale);
        await pastDeadline((await latestIntent()).id);
        await gatewayButton(page, "Pay successfully").click();

        await expect(notice(page)).toHaveAttribute("data-outcome", "late");
        await expect(page.locator('[data-slot="wallet-spendable"]')).toHaveText(money(0, locale));
        await expect(pendingRows(page)).toHaveCount(1);
        await expect(pendingRows(page).first()).toHaveAttribute("data-state", "under_review");
        await expect(page.locator('[data-slot="wallet-transaction"]')).toHaveCount(0);
      });

      test("tells the shopper a replaced link was replaced, and the newer link still settles", async ({ page }) => {
        await openWallet(page, locale);
        await startTopup(page, 40_000, locale);
        const oldGateway = page.url();
        await page.goto(`${prefixOf(locale)}/profile/wallet`);
        await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
        await pendingRows(page).locator('[data-slot="pending-continue"]').click();
        await page.waitForURL(/\/dev\/mock-gateway\/MOCK-/);
        const newGateway = page.url();
        expect(newGateway).not.toBe(oldGateway);

        await page.goto(oldGateway);
        await gatewayButton(page, "Pay successfully").click();
        await expect(notice(page)).toHaveAttribute("data-outcome", "replaced");
        await expect(page.locator('[data-slot="wallet-spendable"]')).toHaveText(money(0, locale));

        await page.goto(newGateway);
        await gatewayButton(page, "Pay successfully").click();
        await expect(notice(page)).toHaveAttribute("data-outcome", "succeeded");
        await expect(page.locator('[data-slot="wallet-spendable"]')).toHaveText(money(40_000, locale));
      });

      test("checks the amount inline, shows the submitting state and has no axe violations in the dialog", async ({ page }) => {
        await openWallet(page, locale);
        await page.locator('[data-slot="wallet-add-balance"]').click();
        const dialog = page.locator('[data-slot="responsive-dialog"]');
        await expect(dialog).toHaveAttribute("data-mode", viewport === DESKTOP ? "dialog" : "drawer");
        expect((await axe(page)).violations).toEqual([]);
        await dialog.locator('[data-slot="wallet-topup-continue"]').click();
        await expect(dialog.locator('[data-slot="text-field-error"]')).toBeVisible();
        await dialog.locator('input[name="amount"]').fill("999");
        await dialog.locator('[data-slot="wallet-topup-continue"]').click();
        await expect(dialog.locator('input[name="amount"]')).toHaveAttribute("aria-invalid", "true");
        expect((await axe(page)).violations).toEqual([]);
        await page.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
        await expect(page.locator('[data-slot="wallet-add-balance"]')).toBeFocused();
        expect((await latestIntent())).toBeUndefined();
      });
    });
  }
}

test("a return with a top-up id that is not the shopper's says nothing and removes the parameter", async ({ page }) => {
  await openSignedIn(page, PHONE, "/profile");
  await gotoHydrated(page, "/profile/wallet?topup=0190a000-0000-7000-8000-000000000001");
  await expect(page.locator('[data-slot="wallet-balance"]')).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).search).toBe("");
});
