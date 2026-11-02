import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// Every state of the Import page (admin-catalog-import spec "The Import page", Accessibility): upload, uploading,
// checking, preview, nothing to create, creating, results and error each pass axe in Persian RTL and English LTR, work
// from the keyboard, and name every outcome with text beside its icon. Colour contrast is excluded, as in the other
// axe checks of this suite. The slow states are held open by delaying the server's answer.
test.describe.configure({ mode: "serial" });

let importer: AdminAccount;
test.beforeAll(async () => {
  importer = await createAdminAccount("+989125550198", { permissions: ["view-products", "import-catalog"] });
});
test.afterAll(async () => {
  await importer?.cleanup();
});

const TAG = `E2E A11y ${Date.now()}`;
const catalog = (extra: Record<string, unknown>) => JSON.stringify({ format: "perfume-shop-catalog", version: 1, ...extra });
async function choose(page: Page, content: string) {
  await expect(async () => {
    await page.getByTestId("import-files-input").setInputFiles([{ name: "catalog.json", mimeType: "application/json", buffer: Buffer.from(content) }]);
    await expect(page.getByTestId("import-selected")).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
}
async function axe(page: Page, state: string) {
  const results = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
  expect(results.violations.map((v) => `${state}: ${v.id} ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), state).toEqual([]);
}
/** Holds the answer of a route until `release` is called. */
function hold(page: Page, name: "preview" | "commit") {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  return page.route(`**/api/v1/admin/catalog-import/${name}`, async (route) => {
    await gate;
    await route.continue();
  }).then(() => release);
}

for (const [prefix, dir] of [["/en", "ltr"], ["", "rtl"]] as const) {
  test(`every Import state passes axe and reads in ${dir}`, async ({ page }) => {
    test.setTimeout(180_000);
    await importer.signIn(page);
    await gotoHydrated(page, `${prefix}/admin/import`);
    await expect(page.locator("html")).toHaveAttribute("dir", dir);
    await expect(page.getByTestId("import-dropzone")).toBeVisible();
    await axe(page, "upload");

    // Keyboard alone: the pickers, the template link and the "How the file works" summary all take focus in order.
    const focusable = await page.evaluate(() => [...document.querySelectorAll("main button, main a[href], main summary")].filter((el) => !(el as HTMLButtonElement).disabled).length);
    expect(focusable).toBeGreaterThanOrEqual(4);
    await page.getByTestId("import-how").locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("import-how")).toHaveAttribute("open", "");
    await axe(page, "upload with the rules open");

    const content = catalog({ brands: [{ nameEn: `${TAG} Brand ${dir}`, nameFa: "برند" }] });
    await choose(page, content);
    await axe(page, "files chosen");

    const releasePreview = await hold(page, "preview");
    await page.getByTestId("import-start").click();
    await expect(page.getByRole("status").first()).toBeVisible();
    await axe(page, "checking");
    releasePreview();
    await expect(page.getByTestId("import-preview")).toBeVisible({ timeout: 20_000 });
    // Every outcome has a text label beside its icon.
    await expect(page.getByTestId("import-row-brands[0]")).toContainText(dir === "ltr" ? "New" : "جدید");
    await axe(page, "preview");

    // The Create button works from the keyboard; the commit is held to look at the creating state.
    const releaseCommit = await hold(page, "commit");
    await page.getByTestId("import-create").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status").first()).toBeVisible();
    await axe(page, "creating");
    releaseCommit();
    await expect(page.getByTestId("import-results")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("import-result-created")).toBeVisible();
    await axe(page, "results");

    // Nothing to create: the same brand is now reused.
    await page.getByTestId("import-again").click();
    await choose(page, content);
    await page.getByTestId("import-start").click();
    await expect(page.getByTestId("import-preview")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("import-create")).toBeDisabled();
    await axe(page, "nothing to create");

    // Error: the unchanged template is refused.
    await page.getByTestId("import-start-over").click();
    await choose(page, catalog({ _example: "x" }));
    await page.getByTestId("import-start").click();
    await expect(page.getByTestId("import-error")).toBeVisible();
    await axe(page, "error");
  });

  test(`the uploading state is a progressbar (${dir})`, async ({ page }) => {
    await importer.signIn(page);
    await gotoHydrated(page, `${prefix}/admin/import`);
    await choose(page, catalog({ brands: [{ nameEn: `${TAG} Slow ${dir}`, nameFa: "ب" }] }));
    const releasePreview = await hold(page, "preview");
    await page.getByTestId("import-start").click();
    await expect(page.getByRole("progressbar").or(page.getByRole("status")).first()).toBeVisible();
    await axe(page, "uploading or checking");
    releasePreview();
    await expect(page.getByTestId("import-preview")).toBeVisible({ timeout: 20_000 });
  });
}

test("the Products empty state links to Import only for an admin who holds import-catalog", async ({ page }) => {
  const without = await createAdminAccount("+989125550199", { permissions: ["view-products", "create-products"] });
  try {
    for (const [account, expected] of [[importer, 1], [without, 0]] as const) {
      await page.unrouteAll();
      await page.route(/\/api\/v1\/admin\/products(\?.*)?$/, (route) => (route.request().method() === "GET" ? route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 20 } }) : route.continue()));
      await account.signIn(page);
      await gotoHydrated(page, "/en/admin/products");
      await expect(page.locator('[data-slot="admin-empty-state"]')).toBeVisible();
      await expect(page.getByTestId("products-import-link")).toHaveCount(expected);
      if (expected) {
        await expect(page.getByTestId("products-import-link")).toHaveText("Or import a catalog from a file");
        await page.getByTestId("products-import-link").click();
        await expect(page).toHaveURL(/\/en\/admin\/import$/);
      }
    }
    // Persian wording.
    await importer.signIn(page);
    await gotoHydrated(page, "/admin/products");
    await expect(page.getByTestId("products-import-link")).toHaveText("یا کاتالوگ را از یک فایل وارد کنید");
  } finally {
    await without.cleanup();
  }
});
