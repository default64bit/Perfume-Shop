import dotenv from "dotenv";
import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The product page end to end (admin-products spec): create a draft, create a missing brand from the
// picker, edit, see the stale-version and read-only behaviours, through the real API.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `E2E Product ${Date.now()}`;
const BRAND = `E2E Brand ${Date.now()}`;
let superAdmin: AdminAccount;
let viewOnly: AdminAccount;
let pool: pg.Pool;

test.beforeAll(async () => {
  superAdmin = await createAdminAccount("+989125550198");
  viewOnly = await createAdminAccount("+989125550199", { permissions: ["view-products"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
});
test.afterAll(async () => {
  // A perfume and its slug reference each other: clear the slug link first.
  const ids = (await pool.query("SELECT id FROM perfumes WHERE name_en LIKE $1", [`${TAG}%`])).rows.map((r) => r.id as string);
  for (const id of ids) {
    await pool.query("UPDATE perfumes SET slug = NULL WHERE id = $1", [id]);
    for (const table of ["perfume_slugs", "perfume_scent_notes", "perfume_occasions", "perfume_detail_rows"]) await pool.query(`DELETE FROM ${table} WHERE perfume_id = $1`, [id]);
    await pool.query("DELETE FROM perfumes WHERE id = $1", [id]);
  }
  await pool.query("DELETE FROM brands WHERE name_en = $1", [BRAND]);
  await pool?.end();
  await superAdmin?.cleanup();
  await viewOnly?.cleanup();
});

let productId = "";

test("an admin creates a draft, makes a brand from the picker, and the product appears in the list", async ({ page }) => {
  await superAdmin.signIn(page);
  await gotoHydrated(page, "/en/admin/products/new");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("New product");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByText(/\d+ of 10 publication requirements met/)).toBeVisible();

  await page.getByLabel("Name (English)").fill(TAG);
  await page.getByLabel("Name (Persian)").fill("آزمون محصول");
  await expect(page.locator("#product-slug")).toHaveValue(/e2e-product-/);

  await page.getByRole("tab", { name: "Classification" }).click();
  await page.getByRole("button", { name: "+ New brand" }).click();
  await page.getByLabel("English name").fill(BRAND);
  await page.getByRole("button", { name: "Create brand" }).click();
  await expect(page.getByRole("button", { name: BRAND, pressed: true })).toBeVisible();
  await page.getByRole("button", { name: "Warm", pressed: false }).click();

  await page.getByRole("tab", { name: "Detail rows" }).click();
  await page.getByRole("button", { name: "Add row" }).click();
  await page.getByLabel("Label (Persian)").fill("ماندگاری");
  await page.getByLabel("Label (English)").fill("Longevity");
  await page.getByLabel("Value (Persian)").fill("زیاد");
  await page.getByLabel("Value (English)").fill("High");

  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/products\/[0-9a-f-]{36}$/);
  productId = page.url().split("/").pop()!;
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(TAG);

  // The same product, reloaded from the server.
  await gotoHydrated(page, `/en/admin/products/${productId}`);
  await expect(page.getByLabel("Name (Persian)")).toHaveValue("آزمون محصول");
  await page.getByRole("tab", { name: "Classification" }).click();
  await expect(page.getByRole("button", { name: BRAND, pressed: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Warm", pressed: true })).toBeVisible();

  await gotoHydrated(page, `/en/admin/products?q=${encodeURIComponent(TAG)}`);
  await expect(page.locator("tbody tr").filter({ hasText: TAG })).toBeVisible();
});

test("editing saves, and a save from an out-of-date copy offers the latest version", async ({ page, browser }) => {
  await superAdmin.signIn(page);
  await gotoHydrated(page, `/en/admin/products/${productId}`);
  await page.getByLabel("Name (English)").fill(`${TAG} edited`);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${TAG} edited`);

  // A second session changes the same perfume first; this page's copy is now out of date.
  const other = await browser.newPage();
  await superAdmin.signIn(other);
  await gotoHydrated(other, `/en/admin/products/${productId}`);
  await other.getByLabel("Name (Persian)").fill("نسخهٔ دیگر");
  await other.getByRole("button", { name: "Save draft" }).click();
  await expect(other.getByText("Product saved.")).toBeVisible();
  await other.close();

  await page.getByLabel("Name (English)").fill(`${TAG} stale`);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("This product was changed elsewhere")).toBeVisible();
  await page.getByRole("button", { name: "Load the latest version" }).click();
  await expect(page.getByLabel("Name (Persian)")).toHaveValue("نسخهٔ دیگر");
  await expect(page.getByLabel("Name (English)")).toHaveValue(`${TAG} edited`);
});

test("the API refuses an unknown brand and an out-of-date version, and a view-only admin sees a read-only form", async ({ page }) => {
  await superAdmin.signIn(page);
  await gotoHydrated(page, `/en/admin/products/${productId}`);
  const result = await page.evaluate(async (id) => {
    const current = await (await fetch(`/api/v1/admin/products/${id}`)).json();
    const put = async (patch: Record<string, unknown>) => {
      const response = await fetch(`/api/v1/admin/products/${id}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ nameEn: current.nameEn, nameFa: current.nameFa, slug: current.slug, noteIds: [], occasionIds: [], detailRows: current.detailRows, prices: {}, images: [], expectedUpdatedAt: current.updatedAt, brandId: current.brandId, ...patch }),
      });
      return { status: response.status, body: await response.json() };
    };
    return { unknownBrand: await put({ brandId: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b" }), stale: await put({ expectedUpdatedAt: "2020-01-01T00:00:00.000Z" }) };
  }, productId);
  expect([result.unknownBrand.status, result.unknownBrand.body.data.code, result.unknownBrand.body.data.fieldErrors]).toEqual([400, "validation_failed", { brandId: ["not_found"] }]);
  expect([result.stale.status, result.stale.body.data.code]).toEqual([409, "stale_version"]);

  await viewOnly.signIn(page);
  await gotoHydrated(page, `/en/admin/products/${productId}`);
  await expect(page.getByText("You can view this product but not edit it.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save draft" })).toHaveCount(0);
  await expect(page.getByLabel("Name (English)")).toBeDisabled();
  expect((await page.goto("/en/admin/products/new"))?.status()).toBe(404);
});
