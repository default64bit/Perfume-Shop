import dotenv from "dotenv";
import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The `@cross-browser` subset of the admin Reviews and Wallets effort, run in Chromium, Firefox and
// WebKit: the review Sheet opens, closes and returns focus to its row; the adjustment dialog traps
// focus, closes with Escape and returns focus to the button that opened it.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `e2exb${Date.now()}`;
const PHONE_BASE = 9_160_000_000 + (Date.now() % 1_000_000) * 10;
let admin: AdminAccount;
let pool: pg.Pool;
let brandId = "";
let perfumeId = "";
let reviewId = "";
let shopperId = "";
let walletUserId = "";
const userIds: string[] = [];

async function user(given: string) {
  const row = await pool.query("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name) VALUES ($1, now(), $2, 'Shopper') RETURNING id", [`+98${PHONE_BASE + userIds.length}`, given]);
  userIds.push(row.rows[0].id as string);
  return row.rows[0].id as string;
}

test.beforeAll(async () => {
  admin = await createAdminAccount("+989125550321");
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  brandId = (await pool.query("INSERT INTO brands (name_en, search_text) VALUES ($1, $1) RETURNING id", [TAG])).rows[0].id as string;
  perfumeId = (await pool.query("INSERT INTO perfumes (name_en, name_fa, description_en, description_fa, brand_id, gender, temperature, search_text) VALUES ($1, 'عطر', 'd', 'د', $2, 'both', 'warm', $1) RETURNING id", [TAG, brandId])).rows[0].id as string;
  await pool.query("INSERT INTO perfume_slugs (perfume_id, slug) VALUES ($1, $2)", [perfumeId, TAG]);
  await pool.query("UPDATE perfumes SET slug = $2, status = 'published', published_at = now() WHERE id = $1", [perfumeId, TAG]);
  shopperId = await user("Author");
  walletUserId = await user("Wallet");
  reviewId = (await pool.query("INSERT INTO reviews (user_id, perfume_id, ranking, body, status) VALUES ($1,$2,4,'A quiet scent.','pending') RETURNING id", [shopperId, perfumeId])).rows[0].id as string;
});
test.afterAll(async () => {
  await pool?.query("DELETE FROM reviews WHERE perfume_id = $1", [perfumeId]);
  await pool?.query("UPDATE perfumes SET status = 'draft', published_at = NULL, slug = NULL WHERE id = $1", [perfumeId]);
  await pool?.query("DELETE FROM perfume_slugs WHERE perfume_id = $1", [perfumeId]);
  await pool?.query("DELETE FROM perfumes WHERE id = $1", [perfumeId]);
  await pool?.query("DELETE FROM brands WHERE id = $1", [brandId]);
  await pool?.query("DELETE FROM users WHERE id = ANY($1)", [userIds]);
  await pool?.end();
  await admin?.cleanup();
});

test("the review Sheet opens from a row, closes with Escape and returns focus to the row @cross-browser", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/reviews?q=${TAG}`);
  const row = page.locator("tbody tr").filter({ hasText: "Author Shopper" });
  await expect(row).toBeVisible();
  await row.locator("p.line-clamp-2").click();
  const sheet = page.getByRole("dialog", { name: "Review" });
  await expect(sheet).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`review=${reviewId}`));
  await expect(sheet).toContainText("A quiet scent.");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(page).not.toHaveURL(/review=/);
  await expect(row.getByRole("button", { name: /Actions for/ })).toBeFocused();
  // The close button closes it too.
  await row.getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Open" }).click();
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(row.getByRole("button", { name: /Actions for/ })).toBeFocused();
});

test("the adjustment dialog traps focus, closes with Escape and returns focus to its button @cross-browser", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/wallets/${walletUserId}`);
  const button = page.getByRole("button", { name: "Adjust balance" });
  await expect(button).toBeVisible();
  await button.click();
  const dialog = page.locator('[data-slot="wallet-adjust-dialog"]');
  await expect(dialog).toBeVisible();
  // Tab through every control: focus never leaves the dialog, and wraps around.
  const inside = () => dialog.evaluate((node) => node.contains(document.activeElement));
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press("Tab");
    expect(await inside(), `Tab ${i + 1} stays inside the dialog`).toBe(true);
  }
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press("Shift+Tab");
    expect(await inside(), `Shift+Tab ${i + 1} stays inside the dialog`).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();
});
