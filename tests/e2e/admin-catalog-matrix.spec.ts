import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The admin catalog pages in every combination of locale (fa RTL / en LTR), colour scheme and screen
// size: each renders without axe violations, in the right direction and scheme, with no horizontal page
// scroll. Colour contrast is excluded, as in the other axe checks of this suite. The empty states are
// reached by answering the list request with no rows, so the matrix does not depend on the database.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `E2E Matrix ${Date.now()}`;
let admin: AdminAccount;
let pool: pg.Pool;
let productId = "";
let stagedSizeId = "";
const STAGED_ML = 970 + Math.floor(Math.random() * 29); // 970..998: never a seeded size

test.beforeAll(async () => {
  admin = await createAdminAccount("+989125550211");
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const search = TAG.toLowerCase();
  productId = (await pool.query("INSERT INTO perfumes (name_en, name_fa, status, search_text) VALUES ($1, 'ماتریس', 'draft', $2) RETURNING id", [TAG, search])).rows[0].id as string;
  await pool.query("INSERT INTO brands (name_en, search_text) VALUES ($1, $2)", [TAG, search]);
  await pool.query("INSERT INTO scent_notes (name_en, name_fa, search_text) VALUES ($1, 'ماتریس', $2)", [TAG, search]);
  await pool.query("INSERT INTO occasions (name_en, name_fa, search_text) VALUES ($1, 'ماتریس', $2)", [TAG, search]);
  stagedSizeId = (await pool.query("INSERT INTO bottle_sizes (size_ml, enabled) VALUES ($1, false) RETURNING id", [STAGED_ML])).rows[0].id as string;
});
test.afterAll(async () => {
  await pool?.query("DELETE FROM perfumes WHERE id = $1", [productId]);
  for (const table of ["brands", "scent_notes", "occasions"]) await pool?.query(`DELETE FROM ${table} WHERE name_en = $1`, [TAG]);
  await pool?.query("DELETE FROM bottle_sizes WHERE id = $1", [stagedSizeId]);
  await pool?.end();
  await admin?.cleanup();
});

const LISTS = ["products", "brands", "scent-notes", "occasions", "bottle-sizes"] as const;
/** `open` runs the axe check with a dialog open: the Bottle sizes create dialog, or the confirmation of Disable on an enabled size. */
const PAGES: { name: string; path: string; empty?: (typeof LISTS)[number]; open?: "create" | "disable" }[] = [
  ...LISTS.map((name) => ({ name: `${name} list`, path: `/admin/${name}` })),
  ...LISTS.map((name) => ({ name: `${name} empty state`, path: `/admin/${name}`, empty: name })),
  { name: "new product", path: "/admin/products/new" },
  { name: "edit product", path: "/admin/products/ID" },
  { name: "bottle size price panel", path: "/admin/bottle-sizes/SIZE/prices" },
  { name: "bottle sizes create dialog", path: "/admin/bottle-sizes", open: "create" },
  { name: "bottle sizes disable dialog", path: "/admin/bottle-sizes", open: "disable" },
];

/** Answers the list request of an admin list with no rows, so its empty state shows. */
async function emptyList(page: Page, name: (typeof LISTS)[number]) {
  await page.route(new RegExp(`/api/v1/admin/${name}(\\?.*)?$`), (route) =>
    route.request().method() === "GET" ? route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 20 } }) : route.continue(),
  );
}

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["desktop", { width: 1280, height: 800 }], ["mobile", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}: every catalog page passes axe and fits the screen`, async ({ page }) => {
        test.setTimeout(240_000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await admin.signIn(page);
        for (const entry of PAGES) {
          await page.unrouteAll();
          if (entry.empty) await emptyList(page, entry.empty);
          const path = `${locale === "en" ? "/en" : ""}${entry.path.replace("ID", productId).replace("SIZE", stagedSizeId)}`;
          await gotoHydrated(page, path);
          await expect(page.locator("main h1, main h2").first(), entry.name).toBeVisible();
          if (entry.empty) await expect(page.locator('[data-slot="admin-empty-state"]'), entry.name).toBeVisible();
          else if (entry.name.endsWith("list") || entry.name === "bottle size price panel") await expect(page.locator("table tbody tr").first(), entry.name).toBeVisible();
          if (entry.open === "create") {
            await page.getByRole("button", { name: locale === "en" ? "New size" : "اندازه جدید" }).first().click();
            await expect(page.getByRole("dialog"), entry.name).toBeVisible();
          }
          if (entry.open === "disable") {
            // The first enabled row (a seeded size): its only action is Disable.
            const enabledRow = page.locator("tbody tr").filter({ has: page.locator('[data-slot="badge"]', { hasText: locale === "en" ? /^Enabled$/ : /^فعال$/ }) }).first();
            await enabledRow.getByRole("button", { name: /^(Actions for|عملیات)/ }).click();
            await page.getByRole("menuitem").first().click();
            await expect(page.getByRole("alertdialog"), entry.name).toBeVisible();
          }

          await expect(page.locator("html"), entry.name).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
          await expect(page.locator("html"), entry.name).toHaveAttribute("lang", new RegExp(`^${locale}`));
          expect(await page.evaluate(() => document.documentElement.classList.contains("dark")), `${entry.name} scheme`).toBe(scheme === "dark");
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          expect(overflow, `${entry.name} horizontal overflow`).toBeLessThanOrEqual(0);

          const results = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
          expect(results.violations.map((v) => `${entry.name} — ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
        }
      });
    }
  }
}
