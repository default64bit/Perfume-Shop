import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The Bottle sizes price panel's leave guard (admin-bottle-sizes spec), which needs the real router: the page's
// onBeforeRouteUpdate / onBeforeRouteLeave hooks do not run in a component mount. The rest of the feature is covered by
// the component and integration tests, the catalog walkthrough (stage, price, enable, disable), the guard matrix and
// the catalog accessibility matrix. Needs the dev server with the mock SMS adapter.

const PRICER_PHONE = "+989125550215"; // holds manage-bottle-sizes and manage-product-prices
const PANEL_ML = 700 + Math.floor(Math.random() * 99); // 700..798: never one of the seeded sizes
let pricer: AdminAccount;
let pool: pg.Pool;
const created = { perfumes: [] as string[], brands: [] as string[] };

/** A published perfume with no prices at all: the kind the price panel lists under Needs a price. */
async function seedPublishedPerfume(name: string): Promise<string> {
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

/**
 * Gives every published perfume except `exceptPerfumeId` a price for the size, as other admins' work would: the shared
 * development database may hold published perfumes of other specs, which would otherwise crowd the Needs-a-price page.
 */
async function priceOtherPublished(sizeMl: number, exceptPerfumeId: string) {
  await pool.query(
    "INSERT INTO perfume_size_prices (perfume_id, bottle_size_id, price_toman) SELECT p.id, b.id, 100000 FROM perfumes p CROSS JOIN bottle_sizes b WHERE p.status = 'published' AND p.id <> $2 AND b.size_ml = $1 ON CONFLICT DO NOTHING",
    [sizeMl, exceptPerfumeId],
  );
}
const dropSize = async () => {
  await pool.query("DELETE FROM perfume_size_prices WHERE bottle_size_id IN (SELECT id FROM bottle_sizes WHERE size_ml = $1)", [PANEL_ML]);
  await pool.query("DELETE FROM bottle_sizes WHERE size_ml = $1", [PANEL_ML]);
};

/** Removes the perfumes (and brands) this spec seeded. */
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

test.beforeAll(async () => {
  pricer = await createAdminAccount(PRICER_PHONE, { permissions: ["manage-bottle-sizes", "manage-product-prices", "edit-products"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  await dropSize();
});
test.afterAll(async () => {
  await removeSeeded();
  await dropSize();
  await pool?.end();
  await pricer?.cleanup();
});

test("the price panel asks before a scope switch or Back discards an unsaved price", async ({ page }) => {
  const sizeId = (await pool.query("INSERT INTO bottle_sizes (size_ml, enabled) VALUES ($1, false) RETURNING id", [PANEL_ML])).rows[0].id as string;
  const panelPerfumeId = await seedPublishedPerfume("E2E Panel Perfume");
  await priceOtherPublished(PANEL_ML, panelPerfumeId);
  await pricer.signIn(page);
  await gotoHydrated(page, `/en/admin/bottle-sizes/${sizeId}/prices`, { fresh: true });
  const field = page.getByRole("textbox", { name: new RegExp(`^Price of E2E Panel Perfume for ${PANEL_ML} ml$`) });
  await field.fill("1500000");
  await expect(page.getByText("1 unsaved price")).toBeVisible();

  // Leaving with an unsaved entry asks first, and Keep editing stays with the entry intact.
  await page.getByRole("button", { name: "All perfumes" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("Discard unsaved prices?");
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(field).toHaveValue("1,500,000"); // the field groups thousands as it is typed
  await page.getByRole("link", { name: "Back to bottle sizes" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("Discard unsaved prices?");
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect(page).toHaveURL(/\/prices/);
  await expect(field).toHaveValue("1,500,000");
});
