import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { gotoHydrated, settleAnimations } from "./support/page";
import { openSignedIn, removeTestAccount, seedAddresses, seedWallet } from "./support/profile-session";
import { seedShopData, type ShopSeed } from "./support/shop-seed";

// Profile slice 21: the axe matrix. Every profile section and every profile dialog, at 1440 and 390 px,
// in `fa` and `en`, light and dark, with real data on the page (two addresses, a wallet with a hold,
// a waiting and an under-review top-up, and favorites that include an unavailable and an archived
// perfume). Zero violations is the bar; a failure lists each one with its page, dialog and selector.
dotenv.config({ quiet: true });
const DATABASE_URL = process.env.LANDING_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const PHONE = "+989125550271";
const SIZES = { "1440 px": { width: 1440, height: 900 }, "390 px": { width: 390, height: 844 } } as const;

test.skip(!DATABASE_URL, "DATABASE_URL is required to seed the profile data");
test.describe.configure({ mode: "serial" });

let seed: ShopSeed;
test.beforeAll(async () => {
  seed = await seedShopData(DATABASE_URL!, 5);
  const pool = new pg.Pool({ connectionString: DATABASE_URL });
  await pool.query("UPDATE perfumes SET status = 'archived' WHERE slug = $1", [seed.slugs[1]]);
  await pool.end();
});
test.afterAll(async () => {
  await removeTestAccount(PHONE);
  await seed?.cleanup();
});
test.beforeEach(() => removeTestAccount(PHONE));

const minutes = (n: number) => new Date(Date.now() + n * 60_000);
const prefixOf = (locale: "fa" | "en") => (locale === "en" ? "/en" : "");

async function seedEverything(page: Page) {
  await seedAddresses(page, 2);
  await seedWallet(PHONE, async (f, userId) => {
    const accountId = await f.account({ userId });
    await f.post({ accountId, type: "topup_credit", amountToman: 500_000, createdAt: minutes(-60) });
    await f.post({ accountId, type: "order_debit", amountToman: -120_000, createdAt: minutes(-30) });
    await f.post({ accountId, type: "adjustment", amountToman: 5_000, reason: "Goodwill credit", actorUserId: userId, createdAt: minutes(-20) });
    await f.hold({ accountId, amountToman: 50_000 });
    const waiting = await f.intent({ userId, amountToman: 100_000, createdAt: minutes(-5), deadlineAt: minutes(15), redirectCount: 1 });
    await f.attempt({ intentId: waiting, amountToman: 100_000 });
    const review = await f.intent({ userId, amountToman: 250_000, status: "expired", createdAt: minutes(-90), deadlineAt: minutes(-60), redirectCount: 1 });
    await f.reconciliationCase({ intentId: review, reason: "unknown", amountToman: 250_000 });
  });
  const pool = new pg.Pool({ connectionString: DATABASE_URL });
  try {
    const userId = (await pool.query("SELECT id FROM users WHERE phone_e164 = $1", [PHONE])).rows[0]!.id as string;
    for (let index = 0; index < 5; index += 1) {
      await pool.query("INSERT INTO favorites (user_id, perfume_id, created_at) SELECT $1, id, now() - ($3 || ' minutes')::interval FROM perfumes WHERE slug = $2", [userId, seed.slugs[index], String(index + 1)]);
    }
  } finally {
    await pool.end();
  }
}

for (const scheme of ["light", "dark"] as const) {
  for (const locale of ["en", "fa"] as const) {
    for (const [sizeName, viewport] of Object.entries(SIZES)) {
      test.describe(`axe matrix: ${scheme}, ${locale}, ${sizeName}`, () => {
        test.use({ colorScheme: scheme });

        test("every section and every dialog has no violations", async ({ page }) => {
          test.setTimeout(180_000);
          const violations: string[] = [];
          const checked: string[] = [];
          const check = async (label: string) => {
            checked.push(label);
            await settleAnimations(page);
            const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
            for (const violation of results.violations) {
              violations.push(`${label}: ${violation.id} (${violation.impact}) ${violation.nodes.map((node) => node.target.join(" ")).join(" | ")}`);
            }
          };
          const open = async (path: string, ready: string) => {
            await gotoHydrated(page, `${prefixOf(locale)}${path}`);
            await expect(page.locator(ready).first()).toBeVisible({ timeout: 15_000 });
            await expect(page.locator("html")).toHaveClass(scheme === "dark" ? /dark/ : /^(?!.*dark)/);
          };
          const closeWithEscape = async () => {
            await page.keyboard.press("Escape");
            await expect(page.locator('[data-slot="responsive-dialog"], [role="alertdialog"]')).toHaveCount(0);
          };

          await page.setViewportSize(viewport);
          await openSignedIn(page, PHONE, `${prefixOf(locale)}/profile`);
          await seedEverything(page);

          // Account, and the phone-change dialog (steps: number with an error, then the code).
          await open("/profile", '[data-slot="account-form"]');
          await check("account");
          await page.locator('button[data-slot="change-phone"]').click();
          await expect(page.locator('[data-slot="responsive-dialog"]')).toBeVisible();
          await check("phone-change dialog, number step");
          await page.locator('[data-slot="responsive-dialog"] input[name="phone"]').fill("0912 555 0272");
          await page.locator('button[data-slot="phone-change-send"]').click();
          await expect(page.locator('[data-slot="responsive-dialog"] [data-slot="otp-box"]')).toHaveCount(5);
          await check("phone-change dialog, code step");
          await closeWithEscape();

          // Addresses and its three dialogs.
          await open("/profile/addresses", '[data-slot="address-row"]');
          await check("addresses");
          await page.locator('[data-slot="address-add"]').first().click();
          await expect(page.locator('[data-slot="responsive-dialog"]')).toBeVisible();
          await check("add address dialog");
          await page.locator('button[data-slot="address-save"]').click();
          await expect(page.locator('[data-slot="responsive-dialog"] [data-slot="text-field-error"]').first()).toBeVisible();
          await check("add address dialog with errors");
          await closeWithEscape();
          await page.locator('[data-slot="address-edit"]').first().click();
          await expect(page.locator('[data-slot="responsive-dialog"]')).toBeVisible();
          await check("edit address dialog");
          await closeWithEscape();
          await page.locator('[data-slot="address-remove"]').first().click();
          await expect(page.getByRole("alertdialog")).toBeVisible();
          await check("remove address confirmation");
          await closeWithEscape();

          // Wallet and Add balance.
          await open("/profile/wallet", '[data-slot="wallet-balance"]');
          await expect(page.locator('[data-slot="pending-topup"]')).toHaveCount(2);
          await check("wallet");
          await page.locator('[data-slot="wallet-add-balance"]').click();
          await expect(page.locator('[data-slot="responsive-dialog"]')).toBeVisible();
          await check("add balance dialog");
          await page.locator('[data-slot="wallet-topup-continue"]').click();
          await expect(page.locator('[data-slot="responsive-dialog"] [data-slot="text-field-error"]')).toBeVisible();
          await check("add balance dialog with an error");
          await closeWithEscape();

          // Favorites (normal, unavailable and archived rows).
          await open("/profile/favorites", '[data-slot="favorite-row"]');
          await expect(page.locator('[data-slot="favorite-row"]')).toHaveCount(5);
          await check("favorites");

          // Four sections and eight dialog states were all actually scanned.
          expect(checked).toHaveLength(12);
          expect(violations).toEqual([]);
        });
      });
    }
  }
}
