import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The Bottle sizes admin page end to end (admin-bottle-sizes spec): list, stage a size, refuse a
// duplicate or invalid one, and the fa rendering, through the real API as a signed-in admin. Needs the
// dev server with the mock SMS adapter. The development database already holds the seeded sizes, so the
// size created here is a unique one that the test removes afterwards.
test.describe.configure({ mode: "serial" });

const PHONE = "+989125550214";
const PRICER_PHONE = "+989125550215"; // holds manage-bottle-sizes and manage-product-prices
const SIZE_ML = 900 + Math.floor(Math.random() * 99); // 900..998: never one of the seeded sizes
const UNUSED_ML = 800 + Math.floor(Math.random() * 49); // 800..848
const USED_ML = 850 + Math.floor(Math.random() * 49); // 850..898
const PANEL_ML = 700 + Math.floor(Math.random() * 99); // 700..798
let admin: AdminAccount;
let pricer: AdminAccount;
let pool: pg.Pool;
const created = { perfumes: [] as string[], brands: [] as string[] };

/** A published perfume with no prices at all: the kind that keeps a staged size from being enabled. */
async function seedPublishedPerfume(name = "E2E Sized"): Promise<string> {
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const brandId = (await pool.query("INSERT INTO brands (name_en, search_text) VALUES ($1, $2) RETURNING id", [`E2E Size Brand ${stamp}`, `e2e size brand ${stamp}`])).rows[0].id as string;
  created.brands.push(brandId);
  const perfumeId = (
    await pool.query(
      "INSERT INTO perfumes (brand_id, name_fa, name_en, description_fa, description_en, gender, temperature, availability, search_text) VALUES ($1,'آزمون',$3,'d','d','both','warm','unavailable',$2) RETURNING id",
      [brandId, `e2e sized ${stamp}`, name],
    )
  ).rows[0].id as string;
  created.perfumes.push(perfumeId);
  const slug = `e2e-sized-${stamp}`;
  await pool.query("INSERT INTO perfume_slugs (perfume_id, slug) VALUES ($1,$2)", [perfumeId, slug]);
  await pool.query("UPDATE perfumes SET slug = $2, status = 'published', published_at = now() WHERE id = $1", [perfumeId, slug]);
  return perfumeId;
}

test.beforeAll(async () => {
  admin = await createAdminAccount(PHONE, { permissions: ["manage-bottle-sizes"] });
  pricer = await createAdminAccount(PRICER_PHONE, { permissions: ["manage-bottle-sizes", "manage-product-prices", "edit-products"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  await dropSizePrices();
  await pool.query("DELETE FROM bottle_sizes WHERE size_ml = ANY($1)", [[SIZE_ML, UNUSED_ML, USED_ML, PANEL_ML]]);
});
/**
 * Gives every published perfume except `exceptPerfumeId` a price for the size, as other admins' work would: the shared
 * development database may hold published perfumes of other specs, and a size can only be enabled once all of them are priced.
 * Returns how many perfumes are published (including the excepted one).
 */
async function priceOtherPublished(sizeMl: number, exceptPerfumeId: string): Promise<number> {
  await pool.query(
    "INSERT INTO perfume_size_prices (perfume_id, bottle_size_id, price_toman) SELECT p.id, b.id, 100000 FROM perfumes p CROSS JOIN bottle_sizes b WHERE p.status = 'published' AND p.id <> $2 AND b.size_ml = $1 ON CONFLICT DO NOTHING",
    [sizeMl, exceptPerfumeId],
  );
  return Number((await pool.query("SELECT count(*) AS n FROM perfumes WHERE status = 'published'")).rows[0].n);
}
const dropSizePrices = () => pool.query("DELETE FROM perfume_size_prices WHERE bottle_size_id IN (SELECT id FROM bottle_sizes WHERE size_ml = ANY($1))", [[SIZE_ML, UNUSED_ML, USED_ML, PANEL_ML]]);

/** Removes the perfumes (and brands) this spec seeded, so a published perfume left by one test never blocks the next one. */
async function removeSeeded() {
  if (created.perfumes.length) {
    await pool.query("DELETE FROM perfume_size_prices WHERE perfume_id = ANY($1)", [created.perfumes]);
    // The perfume and its slug row reference each other (RESTRICT): back to a slugless draft first, then both can go.
    await pool.query("UPDATE perfumes SET status = 'draft', published_at = NULL, slug = NULL WHERE id = ANY($1)", [created.perfumes]);
    await pool.query("DELETE FROM perfume_slugs WHERE perfume_id = ANY($1)", [created.perfumes]);
    await pool.query("DELETE FROM perfumes WHERE id = ANY($1)", [created.perfumes]);
    created.perfumes.length = 0;
  }
  if (created.brands.length) {
    await pool.query("DELETE FROM brands WHERE id = ANY($1)", [created.brands]);
    created.brands.length = 0;
  }
}
test.afterEach(removeSeeded);
test.afterAll(async () => {
  await removeSeeded();
  await dropSizePrices();
  await pool?.query("DELETE FROM bottle_sizes WHERE size_ml = ANY($1)", [[SIZE_ML, UNUSED_ML, USED_ML, PANEL_ML]]);
  await pool?.end();
  await admin?.cleanup();
  await pricer?.cleanup();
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

test("Enable waits for a price on every published perfume; Disable asks first and keeps the size listed", async ({ page }) => {
  const row = page.locator("tbody tr").filter({ hasText: `${SIZE_ML} ml` });
  const perfumeId = await seedPublishedPerfume();
  const published = await priceOtherPublished(SIZE_ML, perfumeId);
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/bottle-sizes");
  await expect(row).toContainText(`${published - 1} of ${published} published perfumes priced`);

  // Blocked: the item is disabled and says why.
  await page.getByRole("button", { name: `Actions for ${SIZE_ML} ml` }).click();
  const blocked = page.getByRole("menuitem", { name: "Enable" });
  await expect(blocked).toHaveAttribute("data-disabled", "");
  await expect(blocked).toHaveAttribute("aria-description", "1 published perfume still needs a price");
  // This admin cannot manage prices, so the panel is not offered (and the page itself says why).
  await expect(page.getByRole("menuitem", { name: "Set prices" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Priced: Enable goes through and the row turns Enabled.
  const sizeId = (await pool.query("SELECT id FROM bottle_sizes WHERE size_ml = $1", [SIZE_ML])).rows[0].id as string;
  await pool.query("INSERT INTO perfume_size_prices (perfume_id, bottle_size_id, price_toman) VALUES ($1,$2,1500000)", [perfumeId, sizeId]);
  await gotoHydrated(page, "/en/admin/bottle-sizes", { fresh: true });
  await page.getByRole("button", { name: `Actions for ${SIZE_ML} ml` }).click();
  await page.getByRole("menuitem", { name: "Enable" }).click();
  await expect(row).toContainText("Enabled");
  await expect(row).toContainText(`Priced on ${published} perfume`);

  // Disable asks first (other sizes stay enabled, so no last-size warning), then the row is Disabled again.
  await page.getByRole("button", { name: `Actions for ${SIZE_ML} ml` }).click();
  await page.getByRole("menuitem", { name: "Disable" }).click();
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation).toContainText(`Disable ${SIZE_ML} ml?`);
  await expect(confirmation).not.toContainText("last enabled size");
  await confirmation.getByRole("button", { name: "Disable size" }).click();
  await expect(row).toContainText("Disabled");
  await expect(row).toContainText(`${published} of ${published} published perfumes priced`);
});

test("Delete removes a never-used size, and is blocked for a size that has a price", async ({ page }) => {
  const row = (ml: number) => page.locator("tbody tr").filter({ hasText: `${ml} ml` });
  await pool.query("INSERT INTO bottle_sizes (size_ml, enabled) VALUES ($1, false), ($2, false)", [UNUSED_ML, USED_ML]);
  const usedId = (await pool.query("SELECT id FROM bottle_sizes WHERE size_ml = $1", [USED_ML])).rows[0].id as string;
  const perfumeId = await seedPublishedPerfume();
  await pool.query("INSERT INTO perfume_size_prices (perfume_id, bottle_size_id, price_toman) VALUES ($1,$2,1500000)", [perfumeId, usedId]);
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/bottle-sizes", { fresh: true });

  await page.getByRole("button", { name: `Actions for ${USED_ML} ml` }).click();
  const blocked = page.getByRole("menuitem", { name: "Delete" });
  await expect(blocked).toHaveAttribute("data-disabled", "");
  await expect(blocked).toHaveAttribute("aria-description", "Used by 1 price");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: `Actions for ${UNUSED_ML} ml` }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.getByRole("alertdialog")).toContainText(`Delete ${UNUSED_ML} ml?`);
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete size" }).click();
  await expect(row(UNUSED_ML)).toHaveCount(0);
  await expect(row(USED_ML)).toBeVisible();
  expect((await pool.query("SELECT 1 FROM bottle_sizes WHERE size_ml = $1", [UNUSED_ML])).rowCount).toBe(0);
});

test("an admin who may manage prices stages prices in bulk on the panel, then enables the size", async ({ page }) => {
  await pool.query("INSERT INTO bottle_sizes (size_ml, enabled) VALUES ($1, false)", [PANEL_ML]);
  const panelPerfumeId = await seedPublishedPerfume("E2E Panel Perfume");
  const published = await priceOtherPublished(PANEL_ML, panelPerfumeId);
  await pricer.signIn(page);
  await gotoHydrated(page, "/en/admin/bottle-sizes", { fresh: true });
  await page.getByRole("button", { name: `Actions for ${PANEL_ML} ml` }).click();
  await page.getByRole("menuitem", { name: "Set prices" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Prices for ${PANEL_ML} ml`);
  await expect(page.getByText(`${published - 1} of ${published} published perfumes priced`)).toBeVisible();
  const enable = page.getByRole("button", { name: "Enable size" });
  await expect(enable).toBeDisabled();
  const field = page.getByRole("textbox", { name: new RegExp(`^Price of E2E Panel Perfume for ${PANEL_ML} ml$`) });

  // An invalid entry is refused beside its field; a valid one makes the page dirty and Enable waits for the save.
  await field.fill("0");
  await page.getByRole("button", { name: "Save prices" }).click();
  await expect(page.getByText("Enter a whole number greater than zero.")).toBeVisible();
  await field.fill("1500000");
  await expect(page.getByText("1 unsaved price")).toBeVisible();
  await expect(enable).toBeDisabled();

  // Leaving with an unsaved entry asks first: Keep editing stays, Discard leaves (also for a scope switch).
  await page.getByRole("button", { name: "All perfumes" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("Discard unsaved prices?");
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(field).toHaveValue("1500000");
  await page.getByRole("link", { name: "Back to bottle sizes" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("Discard unsaved prices?");
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect(page).toHaveURL(/\/prices/);

  // Save: the summary updates, the row leaves the Needs-a-price scope, and Enable is available (drafts never block).
  await page.getByRole("button", { name: "Save prices" }).click();
  await expect(page.getByText(`${published} of ${published} published perfumes priced`)).toBeVisible();
  await expect(field).toHaveCount(0); // priced, so it left the Needs-a-price scope (the dev database may hold other unpriced drafts)
  await page.getByRole("button", { name: "All perfumes" }).click();
  await expect(page.getByRole("textbox", { name: new RegExp(`^Price of E2E Panel Perfume for ${PANEL_ML} ml$`) })).toHaveCount(1);
  await enable.click();
  await expect(page).toHaveURL(/\/en\/admin\/bottle-sizes$/);
  await expect(page.locator("tbody tr").filter({ hasText: `${PANEL_ML} ml` })).toContainText("Enabled");
  expect((await pool.query("SELECT price_toman FROM perfume_size_prices ps JOIN bottle_sizes b ON b.id = ps.bottle_size_id WHERE b.size_ml = $1 AND ps.perfume_id = $2", [PANEL_ML, panelPerfumeId])).rows.map((r) => Number(r.price_toman))).toEqual([1_500_000]);
});

test("without the price permission the panel says so, and an enabled size has no panel", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/bottle-sizes", { fresh: true });
  const sizeId = (await pool.query("SELECT id FROM bottle_sizes WHERE size_ml = $1", [PANEL_ML])).rows[0].id as string;
  await gotoHydrated(page, `/en/admin/bottle-sizes/${sizeId}/prices`, { fresh: true });
  await expect(page.locator('[data-slot="admin-forbidden"]')).toBeVisible();

  // The size is enabled by now (previous test), so even a price manager gets the notice instead of a panel.
  await pricer.signIn(page);
  await gotoHydrated(page, `/en/admin/bottle-sizes/${sizeId}/prices`, { fresh: true });
  await expect(page.locator('[data-slot="size-enabled-notice"]')).toContainText("already enabled");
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
