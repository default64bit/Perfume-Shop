import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// Scent notes and occasions in the admin end to end (admin-taxonomy spec): create, refuse a
// duplicate, rename, and delete through the real API as a signed-in admin.
test.describe.configure({ mode: "serial" });

const PHONE = "+989125550191";
let admin: AdminAccount;

test.beforeAll(async () => {
  admin = await createAdminAccount(PHONE);
});
test.afterAll(async () => {
  await admin?.cleanup();
});

for (const { path, heading, singular, create } of [
  { path: "scent-notes", heading: "Scent notes", singular: "scent note", create: "Create scent note" },
  { path: "occasions", heading: "Occasions", singular: "occasion", create: "Create occasion" },
]) {
  test(`an admin creates, renames and deletes a ${singular}`, async ({ page }) => {
    const name = `E2E ${singular} ${Date.now()}`;
    const row = (text: string) => page.locator("tbody tr").filter({ hasText: text });
    await admin.signIn(page);
    await gotoHydrated(page, `/en/admin/${path}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);

    await page.getByRole("button", { name: `New ${singular}` }).first().click();
    await page.getByLabel("Persian name").fill("آزمون");
    await page.getByLabel("English name").fill(name);
    await page.getByRole("button", { name: create }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(row(name)).toBeVisible();

    await page.getByRole("button", { name: `New ${singular}` }).first().click();
    await page.getByLabel("Persian name").fill("دیگر");
    await page.getByLabel("English name").fill(name.toUpperCase());
    await page.getByRole("button", { name: create }).click();
    await expect(page.getByText(`A ${singular} with this English name already exists.`)).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();

    await page.getByRole("button", { name: `Actions for ${name}` }).click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    await page.getByLabel("English name").fill(`${name} X`);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(row(`${name} X`)).toBeVisible();

    await page.getByRole("button", { name: `Actions for ${name} X` }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("button", { name: `Delete ${singular}` }).click();
    await expect(row(name)).toHaveCount(0);
  });
}
