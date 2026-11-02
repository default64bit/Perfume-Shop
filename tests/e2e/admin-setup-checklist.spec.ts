import dotenv from "dotenv";
import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The setup checklist through the real server (admin-setup-checklist spec): the status endpoint's
// rules, and the in-place create flow when the catalog really is empty.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const BRAND = `E2E Checklist Brand ${Date.now()}`;
let superAdmin: AdminAccount;
let ordersOnly: AdminAccount;
let pool: pg.Pool;

test.beforeAll(async () => {
  superAdmin = await createAdminAccount("+989125550202");
  ordersOnly = await createAdminAccount("+989125550203", { permissions: ["view-orders"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
});
test.afterAll(async () => {
  await pool?.query("DELETE FROM brands WHERE name_en = $1", [BRAND]);
  await pool?.end();
  await superAdmin?.cleanup();
  await ordersOnly?.cleanup();
});

test("the status endpoint returns met flags only, uncached, for the Products page permission", async ({ page, request }) => {
  expect((await request.get("/api/v1/admin/prerequisites?record=products")).status()).toBe(401);
  await superAdmin.signIn(page);
  const call = (path: string) => page.evaluate(async (url) => {
    const response = await fetch(url);
    return { status: response.status, cache: response.headers.get("cache-control"), body: await response.json() };
  }, path);
  const ok = await call("/api/v1/admin/prerequisites?record=products");
  expect(ok.status).toBe(200);
  expect(ok.cache).toContain("no-store");
  expect(ok.body.record).toBe("products");
  expect(ok.body.items.map((item: { key: string; met: boolean }) => [item.key, typeof item.met])).toEqual([["brand", "boolean"], ["scent-note", "boolean"], ["occasion", "boolean"], ["bottle-size", "boolean"]]);
  expect(Object.keys(ok.body.items[0]).sort()).toEqual(["key", "met"]);
  expect((await call("/api/v1/admin/prerequisites?record=nope")).status).toBe(400);

  await ordersOnly.signIn(page);
  expect((await call("/api/v1/admin/prerequisites?record=products")).status).toBe(403);
});

test("on an empty catalog the admin creates the first brand from the checklist and the item ticks", async ({ page }) => {
  const counts = (await pool.query("SELECT (SELECT count(*) FROM perfumes)::int AS perfumes, (SELECT count(*) FROM brands)::int AS brands")).rows[0];
  test.skip(counts.perfumes > 0 || counts.brands > 0, "needs a catalog with no perfumes and no brands");

  await superAdmin.signIn(page);
  await gotoHydrated(page, "/en/admin/products");
  await expect(page.getByText("Before your first product")).toBeVisible();
  const brandItem = page.locator('[data-slot="setup-checklist"] li').first();
  await expect(brandItem).toHaveAttribute("data-met", "false");
  await brandItem.getByRole("button", { name: "Create brand" }).click();
  await page.getByLabel("English name").fill(BRAND);
  await page.getByRole("dialog").getByRole("button", { name: "Create brand" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(brandItem).toHaveAttribute("data-met", "true");
  // The New product button is never blocked by the checklist.
  await expect(page.getByRole("link", { name: "New product" })).toBeVisible();
});
