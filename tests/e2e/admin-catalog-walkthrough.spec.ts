import dotenv from "dotenv";
import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The acceptance walkthrough of the admin catalog slice through the browser and the real server: an
// admin creates a brand, a scent note and an occasion from the product page, creates and prices a
// perfume, gives it an image, publishes it, sees it in the Products list, and the storefront finds it
// only after publication. The shared development database is not empty, so the names are unique and the
// real fresh-database run is the integration walkthrough (admin-catalog-walkthrough.test.ts). A file
// upload needs the object store, which this environment has no credentials for, so the image is attached
// by a database row standing in for a completed upload.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const STAMP = Date.now();
const WORD = `walkthru${STAMP}`;
const NAME = `Walkthru ${STAMP}`;
const BRAND = `Walkthru Brand ${STAMP}`;
const NOTE = `Walkthru Note ${STAMP}`;
const OCCASION = `Walkthru Occasion ${STAMP}`;
let admin: AdminAccount;
let pool: pg.Pool;
let productId = "";
let mediaId = "";

test.beforeAll(async () => {
  admin = await createAdminAccount("+989125550213");
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
});
test.afterAll(async () => {
  if (productId) {
    await pool.query("UPDATE perfumes SET slug = NULL WHERE id = $1", [productId]);
    for (const table of ["perfume_slugs", "perfume_images", "perfume_size_prices", "perfume_scent_notes", "perfume_occasions"]) await pool.query(`DELETE FROM ${table} WHERE perfume_id = $1`, [productId]);
    await pool.query("DELETE FROM perfumes WHERE id = $1", [productId]);
  }
  if (mediaId) await pool.query("DELETE FROM media_objects WHERE id = $1", [mediaId]);
  await pool.query("DELETE FROM brands WHERE name_en = $1", [BRAND]);
  await pool.query("DELETE FROM scent_notes WHERE name_en = $1", [NOTE]);
  await pool.query("DELETE FROM occasions WHERE name_en = $1", [OCCASION]);
  await pool?.end();
  await admin?.cleanup();
});

test("an admin takes a new perfume from nothing to published, and the storefront shows it only then", async ({ page }) => {
  test.setTimeout(90_000);
  await admin.signIn(page);
  const storefront = async (attempt: string) =>
    page.evaluate(async ({ word, attempt }) => (await (await fetch(`/api/v1/catalog/search-suggestions?q=${word}&cb=${attempt}`)).json()) as { perfumes: { id: string }[] }, { word: WORD, attempt });

  // 1. Create the perfume's draft, making the brand, note and occasion from the pickers.
  await gotoHydrated(page, "/en/admin/products/new");
  await page.getByLabel("Name (English)").fill(`${NAME} ${WORD}`);
  await page.getByLabel("Name (Persian)").fill("آزمون سراسری");
  await page.getByLabel("Description (English)").fill("A walkthrough perfume.");
  await page.getByLabel("Description (Persian)").fill("عطر آزمون.");

  await page.getByRole("tab", { name: "Classification" }).click();
  await page.getByRole("button", { name: "+ New brand" }).click();
  await page.getByLabel("English name").fill(BRAND);
  await page.getByRole("dialog").getByRole("button", { name: "Create brand" }).click();
  await expect(page.getByRole("button", { name: BRAND, pressed: true })).toBeVisible();

  await page.getByRole("button", { name: "+ New scent note" }).click();
  await page.getByRole("dialog").getByLabel("English name").fill(NOTE);
  await page.getByRole("dialog").getByLabel("Persian name").fill("نت آزمون");
  await page.getByRole("dialog").getByRole("button", { name: "Create scent note" }).click();
  await expect(page.getByRole("button", { name: NOTE, pressed: true })).toBeVisible();

  await page.getByRole("button", { name: "+ New occasion" }).click();
  await page.getByRole("dialog").getByLabel("English name").fill(OCCASION);
  await page.getByRole("dialog").getByLabel("Persian name").fill("مناسبت آزمون");
  await page.getByRole("dialog").getByRole("button", { name: "Create occasion" }).click();
  await expect(page.getByRole("button", { name: OCCASION, pressed: true })).toBeVisible();

  await page.getByRole("button", { name: "Both", pressed: false }).click();
  await page.getByRole("button", { name: "Warm", pressed: false }).click();

  // 2. Price every enabled bottle size.
  await page.getByRole("tab", { name: "Prices" }).click();
  const prices = page.locator('input[id^="price-"]:not([id$="-error"])');
  const count = await prices.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index++) await prices.nth(index).fill(String(1_000_000 + index * 500_000));

  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/products\/[0-9a-f-]{36}$/);
  productId = page.url().split("/").pop()!;

  // 3. A draft is listed (as a draft) but invisible to the storefront.
  await gotoHydrated(page, `/en/admin/products?q=${WORD}`);
  const row = page.locator("tbody tr").filter({ hasText: NAME });
  await expect(row).toContainText("Draft");
  expect((await storefront("draft")).perfumes).toEqual([]);

  // 4. Publishing is refused until it has an image: the Images tab is marked, nothing changes.
  await gotoHydrated(page, `/en/admin/products/${productId}`);
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("This product can't be published yet")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Images" }).locator('[data-slot="tab-dot"]')).toBeVisible();
  expect((await pool.query("SELECT status FROM perfumes WHERE id = $1", [productId])).rows[0].status).toBe("draft");

  // 5. The image arrives (see the note at the top), and the same button now publishes.
  mediaId = (await pool.query("INSERT INTO media_objects (bucket, object_key, mime_type, byte_size, width, height) VALUES ('public', $1, 'image/webp', 1000, 600, 800) RETURNING id", [`images/walkthru-${STAMP}.webp`])).rows[0].id as string;
  await pool.query("INSERT INTO perfume_images (perfume_id, media_object_id, alt_fa, alt_en, position, is_primary) VALUES ($1, $2, 'بطری', 'Bottle', 0, true)", [productId, mediaId]);
  await gotoHydrated(page, `/en/admin/products/${productId}`);
  await expect(page.getByText("10 of 10 publication requirements met")).toBeVisible();
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("Product published.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save and keep published" })).toBeVisible();

  // 6. It is a published row in the Products list, and the storefront now finds it.
  await gotoHydrated(page, `/en/admin/products?q=${WORD}`);
  await expect(page.locator("tbody tr").filter({ hasText: NAME })).toContainText("Published");
  expect((await storefront("published")).perfumes.map((card) => card.id)).toEqual([productId]);

  // 7. Archiving takes it off the storefront again.
  await page.locator("tbody tr").filter({ hasText: NAME }).getByRole("button", { name: /^Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Archive" }).click();
  await expect(page.locator("tbody tr").filter({ hasText: NAME })).toContainText("Archived");
  expect((await storefront("archived")).perfumes).toEqual([]);
});
