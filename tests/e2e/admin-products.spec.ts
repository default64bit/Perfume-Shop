import dotenv from "dotenv";
import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The Products list through the real server (admin-products spec): rows, search and filters in the
// URL, validation, and permissions. One draft perfume is inserted for the run and removed after.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `e2e-products-${Date.now()}`;
let superAdmin: AdminAccount;
let ordersOnly: AdminAccount;
let pool: pg.Pool;
let perfumeId: string;

test.beforeAll(async () => {
  superAdmin = await createAdminAccount("+989125550196");
  ordersOnly = await createAdminAccount("+989125550197", { permissions: ["view-orders"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const result = await pool.query(
    "INSERT INTO perfumes (name_fa, name_en, status, search_text) VALUES ($1, $2, 'draft', $2) RETURNING id",
    [`آزمون ${TAG}`, TAG],
  );
  perfumeId = result.rows[0].id as string;
});
test.afterAll(async () => {
  await pool?.query("DELETE FROM perfumes WHERE id = $1", [perfumeId]);
  await pool?.end();
  await superAdmin?.cleanup();
  await ordersOnly?.cleanup();
});

test("an admin finds a perfume by search and narrows or clears the filters through the URL", async ({ page }) => {
  await superAdmin.signIn(page);
  await gotoHydrated(page, `/en/admin/products?q=${TAG}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Products");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  const row = page.locator("tbody tr").filter({ hasText: TAG });
  await expect(row).toBeVisible();
  await expect(row).toContainText("Draft");
  await expect(page.getByRole("link", { name: new RegExp(TAG) })).toHaveAttribute("href", `/en/admin/products/${perfumeId}`);

  await gotoHydrated(page, `/en/admin/products?q=${TAG}&status=published`);
  await expect(page.getByText("No products match")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await expect(page).toHaveURL(/\/en\/admin\/products$/);
  await expect(page.locator("tbody tr").first()).toBeVisible();
});

test("the API validates the query, and guests and admins without view-products are refused", async ({ page, request }) => {
  expect((await request.get("/api/v1/admin/products")).status()).toBe(401);
  await superAdmin.signIn(page);
  const fetchStatus = (path: string) => page.evaluate(async (url) => {
    const response = await fetch(url);
    return { status: response.status, body: await response.json().catch(() => null) };
  }, path);
  const bad = await fetchStatus("/api/v1/admin/products?status=bogus");
  expect([bad.status, bad.body?.data?.code]).toEqual([400, "validation_failed"]);
  const past = await fetchStatus("/api/v1/admin/products?page=999");
  expect(past.status).toBe(200);
  expect(past.body.items).toEqual([]);
  expect(past.body.total).toBeGreaterThan(0);

  await ordersOnly.signIn(page);
  expect((await fetchStatus("/api/v1/admin/products")).status).toBe(403);
  expect((await page.goto("/en/admin/products"))?.status()).toBe(404);
});
