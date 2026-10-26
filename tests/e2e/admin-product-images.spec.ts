import dotenv from "dotenv";
import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The Images tab and the images part of the product API through the real server. Uploading a file
// needs the object store (RustFS), so these checks cover everything that is decided before a file is
// stored: the tab, the permissions, and the server refusing an upload that is not the admin's.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `E2E Images ${Date.now()}`;
let superAdmin: AdminAccount;
let editOnly: AdminAccount;
let pool: pg.Pool;
let productId = "";

test.beforeAll(async () => {
  superAdmin = await createAdminAccount("+989125550206");
  editOnly = await createAdminAccount("+989125550207", { permissions: ["view-products", "edit-products"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const created = await pool.query("INSERT INTO perfumes (name_en, status, search_text) VALUES ($1, 'draft', $2) RETURNING id", [TAG, TAG.toLowerCase()]);
  productId = created.rows[0].id as string;
});
test.afterAll(async () => {
  await pool?.query("DELETE FROM perfume_images WHERE perfume_id = $1", [productId]);
  await pool?.query("DELETE FROM perfumes WHERE id = $1", [productId]);
  await pool?.end();
  await superAdmin?.cleanup();
  await editOnly?.cleanup();
});

const putImages = (page: import("@playwright/test").Page, mediaObjectId: string) =>
  page.evaluate(async ({ id, media }) => {
    const current = await (await fetch(`/api/v1/admin/products/${id}`)).json();
    const body = { nameEn: current.nameEn, slug: current.slug, noteIds: [], occasionIds: [], detailRows: [], prices: {}, images: [{ mediaObjectId: media, altFa: "ا", altEn: "a" }], expectedUpdatedAt: current.updatedAt };
    const response = await fetch(`/api/v1/admin/products/${id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }, { id: productId, media: mediaObjectId });

test("the Images tab lets an admin add and drop image slots, with the counter and the hint", async ({ page }) => {
  await superAdmin.signIn(page);
  await gotoHydrated(page, `/en/admin/products/${productId}`);
  await page.getByRole("tab", { name: "Images" }).click();
  await expect(page.getByText("No images yet.")).toBeVisible();
  await expect(page.getByText("0 / 10")).toBeVisible();
  await page.getByRole("button", { name: "Add image" }).click();
  await expect(page.getByRole("button", { name: "Select file" })).toBeVisible();
  await page.getByRole("button", { name: "Remove row" }).click();
  await expect(page.getByText("No images yet.")).toBeVisible();
});

test("the server refuses an image that is not this admin's staged upload, and edit-products alone cannot change images", async ({ page }) => {
  await superAdmin.signIn(page);
  await gotoHydrated(page, `/en/admin/products/${productId}`);
  const unknown = await putImages(page, "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b");
  expect([unknown.status, unknown.body.data.code]).toEqual([422, "media_invalid"]);

  await editOnly.signIn(page);
  await gotoHydrated(page, `/en/admin/products/${productId}`);
  await page.getByRole("tab", { name: "Images" }).click();
  await expect(page.getByRole("button", { name: "Add image" })).toHaveCount(0);
  const forbidden = await putImages(page, "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b");
  expect([forbidden.status, forbidden.body.data.code, forbidden.body.data.sections]).toEqual([403, "forbidden_section", ["images"]]);
});
