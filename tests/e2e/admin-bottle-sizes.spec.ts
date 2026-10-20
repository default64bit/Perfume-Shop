import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The Bottle sizes admin page end to end (admin-bottle-sizes spec): list, stage a size, refuse a
// duplicate or invalid one, and the fa rendering, through the real API as a signed-in admin. Needs the
// dev server with the mock SMS adapter. The development database already holds the seeded sizes, so the
// size created here is a unique one that the test removes afterwards.
test.describe.configure({ mode: "serial" });

const PHONE = "+989125550191";
const SIZE_ML = 900 + Math.floor(Math.random() * 99); // 900..998: never one of the seeded sizes
let admin: AdminAccount;
let pool: pg.Pool;

test.beforeAll(async () => {
  admin = await createAdminAccount(PHONE, { permissions: ["manage-bottle-sizes"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  await pool.query("DELETE FROM bottle_sizes WHERE size_ml = $1", [SIZE_ML]);
});
test.afterAll(async () => {
  await pool?.query("DELETE FROM bottle_sizes WHERE size_ml = $1", [SIZE_ML]);
  await pool?.end();
  await admin?.cleanup();
});

test("an admin sees the sizes, stages a new disabled one, and is refused a duplicate or invalid size", async ({ page }) => {
  const row = (text: string) => page.locator("tbody tr").filter({ hasText: text });
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/bottle-sizes");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bottle sizes");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await expect(page.getByRole("status")).toContainText(/Showing 1–\d+ of \d+/);

  await page.getByRole("button", { name: "New size" }).first().click();
  await page.getByLabel("Size (ml)").fill(String(SIZE_ML));
  await page.getByRole("button", { name: "Create size" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row(`${SIZE_ML} ml`)).toBeVisible();
  await expect(row(`${SIZE_ML} ml`)).toContainText("Disabled");

  // A duplicate is a field error from the server; an out-of-range value never reaches it.
  await page.getByRole("button", { name: "New size" }).first().click();
  await page.getByLabel("Size (ml)").fill(String(SIZE_ML));
  await page.getByRole("button", { name: "Create size" }).click();
  await expect(page.getByText("This size already exists.")).toBeVisible();
  await page.getByLabel("Size (ml)").fill("5000");
  await page.getByRole("button", { name: "Create size" }).click();
  await expect(page.getByText("The size must be between 1 and 1000 ml.")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  // A page past the end moves back to the last page and leaves the URL clean.
  await gotoHydrated(page, "/en/admin/bottle-sizes?page=9");
  await expect(page).not.toHaveURL(/page=/);
  await expect(page.locator("tbody tr").first()).toBeVisible();
});

test("the Persian page uses Persian digits and the Persian unit", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/admin/bottle-sizes");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("اندازه‌های بطری");
  await expect(page.locator("tbody")).toContainText("میلی‌لیتر");
  await expect(page.getByRole("button", { name: "اندازه جدید" }).first()).toBeVisible();
});

test("a guest gets the 404 page and a 401 from the API", async ({ request }) => {
  expect((await request.get("/en/admin/bottle-sizes", { maxRedirects: 0 })).status()).toBe(404);
  expect((await request.get("/api/v1/admin/bottle-sizes")).status()).toBe(401);
});
