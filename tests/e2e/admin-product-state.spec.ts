import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The lifecycle actions through the real server: publish is refused for an incomplete draft, archive
// and restore follow the allowed transitions, availability needs a published product, and each action
// needs its own permission. A full publish needs an uploaded image (the object store), so the happy
// publish path is covered by the integration tests with an in-memory store.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `E2E State ${Date.now()}`;
let superAdmin: AdminAccount;
let editOnly: AdminAccount;
let pool: pg.Pool;
let productId = "";

test.beforeAll(async () => {
  superAdmin = await createAdminAccount("+989125550208");
  editOnly = await createAdminAccount("+989125550209", { permissions: ["view-products", "edit-products"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const created = await pool.query("INSERT INTO perfumes (name_en, status, search_text) VALUES ($1, 'draft', $2) RETURNING id", [TAG, TAG.toLowerCase()]);
  productId = created.rows[0].id as string;
});
test.afterAll(async () => {
  await pool?.query("DELETE FROM admin_audit_events WHERE entity_id = $1", [productId]).catch(() => undefined);
  await pool?.query("DELETE FROM perfumes WHERE id = $1", [productId]);
  await pool?.end();
  await superAdmin?.cleanup();
  await editOnly?.cleanup();
});

/** POSTs an action with the product's current version (or a given one) and returns the status and body. */
const act = (page: Page, action: string, extra: Record<string, unknown> = {}, version?: string) =>
  page.evaluate(
    async ({ id, action, extra, version }) => {
      const current = await (await fetch(`/api/v1/admin/products/${id}`)).json();
      const response = await fetch(`/api/v1/admin/products/${id}/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...extra, expectedUpdatedAt: version ?? current.updatedAt }),
      });
      return { status: response.status, body: await response.json() };
    },
    { id: productId, action, extra, version },
  );

test("an incomplete draft cannot be published, and nothing changes", async ({ page }) => {
  await superAdmin.signIn(page);
  await gotoHydrated(page, `/en/admin/products/${productId}`);
  const result = await act(page, "publish");
  expect([result.status, result.body.data.code]).toEqual([422, "publication_invalid"]);
  expect(result.body.data.missing).toEqual(expect.arrayContaining(["names", "brand", "images"]));
  const row = await pool.query("SELECT status, published_at FROM perfumes WHERE id = $1", [productId]);
  expect(row.rows[0]).toEqual({ status: "draft", published_at: null });
});

test("availability needs a published product, a stale version is refused, and archive/restore follow the transitions", async ({ page }) => {
  await superAdmin.signIn(page);
  await gotoHydrated(page, `/en/admin/products/${productId}`);
  const onDraft = await act(page, "availability", { available: false });
  expect([onDraft.status, onDraft.body.data.code]).toEqual([409, "invalid_transition"]);
  const stale = await act(page, "archive", {}, "2020-01-01T00:00:00.000Z");
  expect([stale.status, stale.body.data.code]).toEqual([409, "stale_version"]);
  const restoreDraft = await act(page, "restore");
  expect([restoreDraft.status, restoreDraft.body.data.code]).toEqual([409, "invalid_transition"]);

  const archived = await act(page, "archive");
  expect([archived.status, archived.body.status]).toEqual([200, "archived"]);
  const again = await act(page, "archive");
  expect([again.status, again.body.data.code]).toEqual([409, "invalid_transition"]);
  const restored = await act(page, "restore");
  expect([restored.status, restored.body.status]).toEqual([200, "draft"]);
});

test("an admin without the action's permission is refused", async ({ page }) => {
  await editOnly.signIn(page);
  await gotoHydrated(page, `/en/admin/products/${productId}`);
  for (const action of ["publish", "archive", "restore"]) expect((await act(page, action)).status, action).toBe(403);
  expect((await act(page, "availability", { available: false })).status).toBe(403);
  await expect(page.getByRole("button", { name: "Archive" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
});

test("archiving and restoring from the list row actions", async ({ page }) => {
  await superAdmin.signIn(page);
  await gotoHydrated(page, `/en/admin/products?q=${encodeURIComponent(TAG)}`);
  const row = page.getByRole("row").filter({ hasText: TAG });
  await row.getByRole("button", { name: /^Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Archive" }).click();
  await expect(row.getByText("Archived")).toBeVisible();
  await row.getByRole("button", { name: /^Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Restore as draft" }).click();
  await expect(row.getByText("Draft")).toBeVisible();
});
