import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The Brands admin page end to end (admin-taxonomy spec): create, search, edit, and delete through
// the real API, as a signed-in admin. Needs the dev server with the mock SMS adapter.
test.describe.configure({ mode: "serial" });

const PHONE = "+989125550190";
const NAME = `E2E Brand ${Date.now()}`;
let admin: AdminAccount;

test.beforeAll(async () => {
  admin = await createAdminAccount(PHONE);
});
test.afterAll(async () => {
  await admin?.cleanup();
});

test("an admin creates, finds, renames and deletes a brand", async ({ page }) => {
  const row = (text: string) => page.locator("tbody tr").filter({ hasText: text });
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/brands");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Brands");
  // A server-side list request would end the session in the rendered state; nothing may open this dialog on load.
  await expect(page.getByRole("alertdialog")).toHaveCount(0);

  // Create from the dialog, with a duplicate refused as a field error.
  await page.getByRole("button", { name: "New brand" }).first().click();
  await page.getByLabel("English name").fill(NAME);
  await page.getByLabel("Persian alias (optional)").fill("آزمون");
  await page.getByRole("button", { name: "Create brand" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row(NAME)).toBeVisible();

  await page.getByRole("button", { name: "New brand" }).first().click();
  await page.getByLabel("English name").fill(NAME.toLowerCase());
  await page.getByRole("button", { name: "Create brand" }).click();
  await expect(page.getByText("A brand with this name already exists.")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  // Search by text keeps the state in the URL.
  await page.getByLabel("Search brands").fill(NAME.slice(0, 12));
  await expect(page).toHaveURL(/q=E2E/);
  await expect(row(NAME)).toBeVisible();

  // Rename.
  await page.getByRole("button", { name: `Actions for ${NAME}` }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByLabel("English name").fill(`${NAME} X`);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(row(`${NAME} X`)).toBeVisible();

  // Delete (unreferenced).
  await page.getByRole("button", { name: `Actions for ${NAME} X` }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete brand" }).click();
  await expect(row(NAME)).toHaveCount(0);
});

test("a guest gets the 404 page and a 401 from the API", async ({ request }) => {
  expect((await request.get("/en/admin/brands", { maxRedirects: 0 })).status()).toBe(404);
  expect((await request.get("/api/v1/admin/brands")).status()).toBe(401);
});
