import dotenv from "dotenv";
import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// Prices on the product page through the real server (admin-products spec): set them, see them
// again after a reload, and the permission and validation rules of the API.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `E2E Priced ${Date.now()}`;
let superAdmin: AdminAccount;
let editOnly: AdminAccount;
let pool: pg.Pool;
let productId = "";

test.beforeAll(async () => {
  superAdmin = await createAdminAccount("+989125550204");
  editOnly = await createAdminAccount("+989125550205", { permissions: ["view-products", "edit-products"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
});
test.afterAll(async () => {
  const ids = (await pool.query("SELECT id FROM perfumes WHERE name_en = $1", [TAG])).rows.map((r) => r.id as string);
  for (const id of ids) {
    await pool.query("UPDATE perfumes SET slug = NULL WHERE id = $1", [id]);
    for (const table of ["perfume_slugs", "perfume_size_prices", "perfume_scent_notes", "perfume_occasions", "perfume_detail_rows"]) await pool.query(`DELETE FROM ${table} WHERE perfume_id = $1`, [id]);
    await pool.query("DELETE FROM perfumes WHERE id = $1", [id]);
  }
  await pool?.end();
  await superAdmin?.cleanup();
  await editOnly?.cleanup();
});

test("an admin sets prices while creating a draft, and they are there after a reload", async ({ page }) => {
  await superAdmin.signIn(page);
  await gotoHydrated(page, "/en/admin/products/new");
  await page.getByLabel("Name (English)").fill(TAG);
  await page.getByRole("tab", { name: "Prices" }).click();
  const fields = page.locator('[role="tabpanel"][data-state="active"] input');
  await expect(fields.first()).toBeVisible();
  await expect(page.locator('[role="tabpanel"][data-state="active"]').getByText("Toman").first()).toBeVisible();
  await fields.nth(0).fill("1500000");
  await fields.nth(1).fill("2400000");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/products\/[0-9a-f-]{36}$/);
  productId = page.url().split("/").pop()!;

  await gotoHydrated(page, `/en/admin/products/${productId}`);
  await page.getByRole("tab", { name: "Prices" }).click();
  const reloaded = page.locator('[role="tabpanel"][data-state="active"] input');
  await expect(reloaded.nth(0)).toHaveValue("1,500,000");
  await expect(reloaded.nth(1)).toHaveValue("2,400,000");
  await expect(reloaded.nth(2)).toHaveValue("");
});

test("the API refuses an unknown size and a zero price, and edit-products alone cannot change a price", async ({ page }) => {
  type Change = "unknown-size" | "zero-price" | "raise-prices";
  const put = (change: Change) =>
    page.evaluate(async ({ id, change }) => {
      const current = await (await fetch(`/api/v1/admin/products/${id}`)).json();
      const entries = Object.entries(current.prices as Record<string, number>);
      const prices =
        change === "unknown-size" ? { "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b": 1000 } : change === "zero-price" ? { [entries[0]![0]]: 0 } : Object.fromEntries(entries.map(([size, price]) => [size, price + 1]));
      const body = { nameEn: current.nameEn, nameFa: current.nameFa, slug: current.slug, noteIds: [], occasionIds: [], detailRows: [], images: [], prices, expectedUpdatedAt: current.updatedAt };
      const response = await fetch(`/api/v1/admin/products/${id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: response.status, body: await response.json() };
    }, { id: productId, change });

  await superAdmin.signIn(page);
  await gotoHydrated(page, `/en/admin/products/${productId}`);
  const unknown = await put("unknown-size");
  expect([unknown.status, unknown.body.data.code]).toEqual([400, "validation_failed"]);
  const zero = await put("zero-price");
  expect([zero.status, zero.body.data.code]).toEqual([400, "validation_failed"]);

  await editOnly.signIn(page);
  await gotoHydrated(page, `/en/admin/products/${productId}`);
  await page.getByRole("tab", { name: "Prices" }).click();
  await expect(page.locator('[role="tabpanel"][data-state="active"] input').first()).toBeDisabled();
  const forbidden = await put("raise-prices");
  expect([forbidden.status, forbidden.body.data.code, forbidden.body.data.sections]).toEqual([403, "forbidden_section", ["prices"]]);
});
