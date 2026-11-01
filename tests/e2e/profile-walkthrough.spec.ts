import dotenv from "dotenv";
import pg from "pg";
import { expect, test } from "./support/test";
import { gotoHydrated } from "./support/page";
import { seedShopData, type ShopSeed } from "./support/shop-seed";

// The profile acceptance walkthrough (.specs/profile/plan.md): sign in, set names, change the phone
// with the mock SMS, add two addresses and change the default, top up through the mock gateway and
// see the credit and history, leave one top-up pending and continue it, favorite two perfumes,
// archive one and see "No longer listed", remove it, and sign out from the footer, all on a phone-width
// screen. Run it with `just test-e2e-walkthrough`, which gives it a freshly created, migrated and
// seeded throwaway database and its own production build of the app; it needs that database and refuses the shared one.
dotenv.config({ quiet: true });
const DATABASE_URL = process.env.DATABASE_URL;
const PHONE_VIEW = { width: 390, height: 844 };

test.skip(!process.env.WALKTHROUGH, "run through `just test-e2e-walkthrough`, which sets WALKTHROUGH and a throwaway database");
test.describe.configure({ mode: "serial" });

let seed: ShopSeed;
test.beforeAll(async () => {
  expect(new URL(DATABASE_URL!).pathname, "the walkthrough only runs on its throwaway database").toMatch(/perfume_walkthrough_/);
  seed = await seedShopData(DATABASE_URL!, 4);
});
test.afterAll(async () => {
  // The walkthrough's favorites reference the seeded perfumes, which cannot be removed while they exist.
  if (seed) await sql("DELETE FROM favorites WHERE perfume_id IN (SELECT id FROM perfumes WHERE slug = ANY($1))", [seed.slugs]);
  await seed?.cleanup();
});

const PHONES = { en: { first: "09125550301", second: "09125550302" }, fa: { first: "09125550311", second: "09125550312" } } as const;
const digitsOf = (text: string, locale: "fa" | "en") => (locale === "fa" ? text.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!).replaceAll(",", "٬") : text);
const prefixOf = (locale: "fa" | "en") => (locale === "en" ? "/en" : "");
async function sql(statement: string, params: unknown[] = []) {
  const pool = new pg.Pool({ connectionString: DATABASE_URL });
  try {
    return (await pool.query(statement, params)).rows as Record<string, unknown>[];
  } finally {
    await pool.end();
  }
}

for (const locale of ["en", "fa"] as const) {
  const prefix = prefixOf(locale);
  const phones = PHONES[locale];

  test(`the acceptance walkthrough, on a phone-width screen (${locale})`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize(PHONE_VIEW);
    const steps = async (name: string, run: () => Promise<void>) => test.step(name, run);

    await steps("sign in with the mock SMS", async () => {
      await gotoHydrated(page, prefix || "/");
      const dialog = page.getByRole("dialog");
      // The fourth tab is a skeleton until the session is known; only then is the last button Login (before, it is Cart).
      await expect(page.locator('[data-slot="tab-skeleton"]')).toHaveCount(0);
      await page.locator('[data-slot="mobile-tab-bar"] button').last().click();
      await expect(dialog).toBeVisible();
      await dialog.locator("input[type=tel]").fill(phones.first);
      await dialog.locator("input[type=tel]").press("Enter");
      await expect(dialog.locator('[data-slot="otp-box"]')).toHaveCount(5);
      await dialog.getByRole("button", { name: /Continue|ادامه/ }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.locator('[data-slot="mobile-tab-bar"] a[href$="/profile"]')).toBeVisible();
    });

    await steps("set the names", async () => {
      await page.locator('[data-slot="mobile-tab-bar"] a[href$="/profile"]').click();
      await expect(page.locator('[data-slot="account-form"]')).toBeVisible();
      await page.locator('input[name="givenName"]').fill("Sara");
      await page.locator('input[name="familyName"]').fill("Ahmadi");
      await page.locator('button[data-slot="account-save"]').click();
      await expect(page.locator('button[data-slot="account-save"]')).toBeDisabled();
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
      await expect(page.locator('input[name="givenName"]')).toHaveValue("Sara");
      await expect(page.locator('input[name="familyName"]')).toHaveValue("Ahmadi");
    });

    await steps("change the phone number with the mock SMS", async () => {
      await page.locator('button[data-slot="change-phone"]').click();
      const dialog = page.locator('[data-slot="responsive-dialog"]');
      await expect(dialog).toHaveAttribute("data-mode", "drawer");
      await dialog.locator('input[name="phone"]').fill(phones.second);
      await page.locator('button[data-slot="phone-change-send"]').click();
      await expect(dialog.locator('[data-slot="otp-box"]')).toHaveCount(5);
      await page.locator('button[data-slot="phone-change-verify"]').click();
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('input[name="phone"]')).toHaveValue(digitsOf(`${phones.second.slice(0, 4)} ${phones.second.slice(4, 7)} ${phones.second.slice(7)}`, locale));
      const stored = await sql("SELECT phone_e164 FROM users WHERE phone_e164 = $1", [`+98${phones.second.slice(1)}`]);
      expect(stored).toHaveLength(1);
    });

    await steps("add two addresses and change the default", async () => {
      await page.goto(`${prefix}/profile/addresses`);
      await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
      const rows = page.locator('[data-slot="address-row"]');
      for (const city of ["Tehran", "Shiraz"]) {
        await page.locator('[data-slot="address-add"]').first().click();
        const dialog = page.locator('[data-slot="responsive-dialog"]');
        await expect(dialog).toBeVisible();
        await dialog.locator('[data-slot="province-select"] input[role="combobox"]').fill(city === "Tehran" ? "Tehran" : "Fars");
        await page.locator(`[data-slot="province-select-option"][data-key="${city === "Tehran" ? "tehran" : "fars"}"]`).click();
        for (const [name, value] of Object.entries({ city, postalCode: "1234567890", addressText: `${city} street, No. 1`, recipientPhone: "0912 111 2233" })) {
          await dialog.locator(`[name="${name}"]`).fill(value);
        }
        await dialog.locator('button[data-slot="address-save"]').click();
        await expect(dialog).toHaveCount(0);
      }
      await expect(rows).toHaveCount(2);
      // The first address became the default; choosing the second moves the badge.
      await expect(rows.first().locator('[data-slot="address-default-badge"]')).toBeVisible();
      await rows.nth(1).locator("label").click();
      // The new default moves to the top of the list.
      await expect(rows.first().locator('[data-slot="address-title"]')).toHaveText("Shiraz");
      await expect(rows.first().locator('[data-slot="address-default-badge"]')).toBeVisible();
      await expect(page.locator('[data-slot="address-default-badge"]')).toHaveCount(1);
    });

    await steps("top up through the mock gateway and see the credit and the history", async () => {
      await page.goto(`${prefix}/profile/wallet`);
      await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
      await page.locator('[data-slot="wallet-add-balance"]').click();
      await page.locator('[data-slot="responsive-dialog"] input[name="amount"]').pressSequentially("200000");
      await page.locator('[data-slot="wallet-topup-continue"]').click();
      await page.waitForURL(/\/dev\/mock-gateway\/MOCK-/, { timeout: 20_000 });
      await page.getByRole("button", { name: "Pay successfully" }).click();
      await page.waitForURL(new RegExp(`${prefix}/profile/wallet`));
      await expect(page.locator('[data-slot="wallet-topup-notice"]')).toHaveAttribute("data-outcome", "succeeded");
      await expect(page.locator('[data-slot="wallet-spendable"]')).toContainText(digitsOf("200,000", locale));
      await expect(page.locator('[data-slot="wallet-transaction"]')).toHaveCount(1);
    });

    await steps("leave one top-up pending and continue it", async () => {
      await page.locator('[data-slot="wallet-add-balance"]').click();
      await page.locator('[data-slot="responsive-dialog"] input[name="amount"]').pressSequentially("70000");
      await page.locator('[data-slot="wallet-topup-continue"]').click();
      await page.waitForURL(/\/dev\/mock-gateway\/MOCK-/, { timeout: 20_000 });
      // Walk away from the bank without paying.
      await page.goto(`${prefix}/profile/wallet`);
      await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
      const pending = page.locator('[data-slot="pending-topup"]');
      await expect(pending).toHaveCount(1);
      await expect(pending).toContainText(digitsOf("70,000", locale));
      await expect(page.locator('[data-slot="wallet-spendable"]')).toContainText(digitsOf("200,000", locale));
      await pending.locator('[data-slot="pending-continue"]').click();
      await page.waitForURL(/\/dev\/mock-gateway\/MOCK-/, { timeout: 20_000 });
      await page.getByRole("button", { name: "Pay successfully" }).click();
      await page.waitForURL(new RegExp(`${prefix}/profile/wallet`));
      await expect(page.locator('[data-slot="wallet-topup-notice"]')).toHaveAttribute("data-outcome", "succeeded");
      await expect(page.locator('[data-slot="wallet-spendable"]')).toContainText(digitsOf("270,000", locale));
      await expect(page.locator('[data-slot="pending-topup"]')).toHaveCount(0);
      await expect(page.locator('[data-slot="wallet-transaction"]')).toHaveCount(2);
    });

    await steps("favorite two perfumes", async () => {
      // Every seeded perfume is published again (the other locale's run archived one at its end).
      await sql("UPDATE perfumes SET status = 'published' WHERE slug = ANY($1)", [seed.slugs]);
      await page.goto(`${prefix}/shop`);
      await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
      const hearts = page.locator('[data-slot="shop-product"] [data-slot="favorite"]');
      await expect(hearts.first()).toBeVisible();
      for (const index of [0, 1]) {
        await hearts.nth(index).click();
        await expect(hearts.nth(index)).toHaveAttribute("aria-pressed", "true");
      }
      await expect.poll(async () => (await sql("SELECT count(*)::int AS n FROM favorites f JOIN users u ON u.id = f.user_id WHERE u.phone_e164 = $1", [`+98${phones.second.slice(1)}`]))[0]!.n).toBe(2);
    });

    await steps("archive one and see No longer listed, then remove it", async () => {
      const favorited = await sql("SELECT p.slug FROM favorites f JOIN perfumes p ON p.id = f.perfume_id JOIN users u ON u.id = f.user_id WHERE u.phone_e164 = $1 ORDER BY f.created_at", [`+98${phones.second.slice(1)}`]);
      expect(favorited).toHaveLength(2);
      await sql("UPDATE perfumes SET status = 'archived' WHERE slug = $1", [favorited[0]!.slug]);
      await page.goto(`${prefix}/profile/favorites`);
      await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
      const rows = page.locator('[data-slot="favorite-row"]');
      await expect(rows).toHaveCount(2);
      const archived = rows.filter({ has: page.locator('[data-slot="favorite-archived"]') });
      await expect(archived).toHaveCount(1);
      await expect(archived.locator("a")).toHaveCount(0);
      await archived.locator('[data-slot="favorite-remove"]').click();
      await expect(rows).toHaveCount(1);
      await expect(rows.first().locator('[data-slot="favorite-link"]')).toBeVisible();
    });

    await steps("sign out from the footer", async () => {
      await page.locator('[data-slot="footer-sign-out"]').scrollIntoViewIfNeeded();
      await page.locator('[data-slot="footer-sign-out"]').click();
      await page.getByRole("alertdialog").getByRole("button", { name: /Sign out|خروج/ }).click();
      await expect(page).not.toHaveURL(/\/profile/);
      expect(await page.evaluate(() => fetch("/api/v1/auth/session").then((response) => response.json()))).toMatchObject({ loggedIn: false });
      await page.goto(`${prefix}/profile/wallet`);
      await expect(page).toHaveURL(/\/sign-in\?redirect=/);
    });
  });
}
