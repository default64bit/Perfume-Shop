import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The import preview through the real server (admin-catalog-import spec): the route's guards, then upload to preview
// in both languages. The preview writes nothing, so no object store is needed.
test.describe.configure({ mode: "serial" });

let importer: AdminAccount;
let ordersOnly: AdminAccount;
test.beforeAll(async () => {
  importer = await createAdminAccount("+989125550196", { permissions: ["view-products", "import-catalog"] });
  ordersOnly = await createAdminAccount("+989125550197", { permissions: ["view-orders"] });
});
test.afterAll(async () => {
  await importer?.cleanup();
  await ordersOnly?.cleanup();
});

const TAG = `E2E ${Date.now()}`;
const document = (extra: Record<string, unknown> = {}) => JSON.stringify({ format: "perfume-shop-catalog", version: 1, ...extra });

/** A same-origin browser multipart post, so Sec-Fetch-Site and the cookies are the real ones. */
async function post(page: Page, parts: { name: string; body: string | number; filename?: string }[], headers: Record<string, string> = {}, raw?: { type: string; body: string }) {
  return page.evaluate(
    async ({ parts, headers, raw }) => {
      let body: BodyInit;
      if (raw) body = new Blob([raw.body], { type: raw.type });
      else {
        const form = new FormData();
        for (const part of parts) {
          const content = typeof part.body === "number" ? new Uint8Array(part.body).fill(7) : part.body;
          if (part.filename) form.append(part.name, new Blob([content as BlobPart]), part.filename);
          else form.append(part.name, content as string);
        }
        body = form;
      }
      const response = await fetch("/api/v1/admin/catalog-import/preview", { method: "POST", headers, body });
      return { status: response.status, cache: response.headers.get("cache-control"), body: await response.json().catch(() => null) };
    },
    { parts, headers, raw },
  );
}
/** Chooses a catalog.json; retried because the admin shell may still re-render the page once the session arrives. */
async function choose(page: Page, content: string) {
  await expect(async () => {
    await page.getByTestId("import-files-input").setInputFiles([{ name: "catalog.json", mimeType: "application/json", buffer: Buffer.from(content) }]);
    await expect(page.getByTestId("import-selected")).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
}
const catalogPart = (extra: Record<string, unknown> = {}) => ({ name: "catalog", body: document(extra), filename: "catalog.json" });

test("a guest gets 401 and an admin without import-catalog gets 403", async ({ page }) => {
  await page.goto("/en");
  expect((await post(page, [catalogPart()])).status).toBe(401);
  await ordersOnly.signIn(page);
  await gotoHydrated(page, "/en");
  expect((await post(page, [catalogPart()])).status).toBe(403);
  expect(await page.evaluate(async () => (await fetch("/api/v1/admin/catalog-import/template")).status)).toBe(403);
});

test("the guards: cross-site 403, non-multipart 415, over-cap 422 and 413, a bad file 422; nothing is cached", async ({ page, request }) => {
  await importer.signIn(page);
  await gotoHydrated(page, "/en");
  const cross = await request.post("/api/v1/admin/catalog-import/preview", { headers: { origin: "https://evil.example", "content-type": "multipart/form-data; boundary=x" }, data: Buffer.from("x") });
  expect(cross.status()).toBe(403);
  expect((await cross.json()).data.code).toBe("csrf_rejected");

  const json = await post(page, [], { "content-type": "application/json" }, { type: "application/json", body: "{}" });
  expect([json.status, json.body.data.code]).toEqual([415, "unsupported_media_type"]);

  const perfumes = Array.from({ length: 68 }, () => ({}));
  const over = await post(page, [catalogPart({ perfumes })]);
  expect([over.status, over.body.data]).toEqual([422, { code: "import_over_cap", cap: "perfumes", limit: 50, actual: 68 }]);

  const big = await post(page, [catalogPart(), { name: "files", body: 97 * 1024 * 1024, filename: "huge.jpg" }]);
  expect([big.status, big.body.data.code]).toEqual([413, "too_large"]);

  const version = await post(page, [{ name: "catalog", body: JSON.stringify({ format: "perfume-shop-catalog", version: 2 }), filename: "catalog.json" }]);
  expect([version.status, version.body.data.code]).toEqual([422, "import_invalid_file"]);
  const template = await post(page, [catalogPart({ _example: "delete me" })]);
  expect([template.status, template.body.data.code]).toEqual([422, "import_is_template"]);

  const ok = await post(page, [catalogPart({ brands: [{ nameEn: `${TAG} Brand` }] })]);
  expect(ok.status).toBe(200);
  expect(ok.cache).toBe("private, no-store");
  expect(ok.body.brands[0]).toMatchObject({ outcome: "create", nameEn: `${TAG} Brand` });
  expect(ok.body.fingerprint).toMatch(/^[0-9a-f]{64}$/);
});

for (const [prefix, dir] of [["/en", "ltr"], ["", "rtl"]] as const) {
  test(`upload to preview (${prefix || "fa"}): tiles, tabs, badges, warnings and reasons`, async ({ page }) => {
    await importer.signIn(page);
    await gotoHydrated(page, `${prefix}/admin/import`);
    await expect(page.locator("html")).toHaveAttribute("dir", dir);
    const catalog = document({
      brands: [{ nameEn: `${TAG} Aurel`, nameFa: "اورل" }, { nameEn: `${TAG} Aurel`, nameFa: "اورل" }, { nameEn: `${TAG} Zar`, nameFa: "الف" }, { nameEn: `${TAG} Zar`, nameFa: "ب" }],
      scentNotes: [{ nameEn: `${TAG} Oud` }, { nameEn: `${TAG} <b>Rose</b>`, nameFa: "گل" }],
      occasions: [{ nameEn: `${TAG} Evening`, nameFa: "شب", image: { file: "x.jpg" } }],
    });
    await choose(page, catalog);
    await expect(page.getByTestId("import-selected")).toContainText("catalog.json");
    await page.getByTestId("import-start").click();
    await expect(page.getByTestId("import-preview")).toBeVisible({ timeout: 20_000 });

    await expect(page.getByTestId("import-tile-leftOut")).toContainText(dir === "ltr" ? "2" : "۲");
    await expect(page.getByTestId("import-row-brands[0]")).toContainText(dir === "ltr" ? "New" : "جدید");
    await expect(page.getByTestId("import-not-imported")).toContainText("brands[2].nameFa");
    await expect(page.getByTestId("import-not-imported")).toContainText("scentNotes[0].nameFa");
    await page.getByTestId("import-tab-scentNotes").click();
    // File text is plain text: markup in a name is shown as typed, never as an element.
    await expect(page.getByText(`${TAG} <b>Rose</b>`)).toBeVisible();
    await expect(page.locator("b", { hasText: "Rose" })).toHaveCount(0);
    await page.getByTestId("import-tab-headsUp").click();
    await expect(page.getByTestId("import-headsup")).toContainText("occasions[0].image");

    await page.getByTestId("import-start-over").click();
    await expect(page.getByTestId("import-dropzone")).toBeVisible();
  });
}

for (const [prefix, dir] of [["/en", "ltr"], ["", "rtl"]] as const) {
  test(`perfumes tab (${prefix || "fa"}): draft with its checklist, new brand, left out with a path, nothing to create`, async ({ page }) => {
    await importer.signIn(page);
    await gotoHydrated(page, `${prefix}/admin/import`);
    await expect(page.locator("html")).toHaveAttribute("dir", dir);
    await choose(page, document({ perfumes: [{ nameEn: `${TAG} Oud Nuit`, nameFa: "عود", brand: `${TAG} Fresh` }, { nameEn: `${TAG} Typo`, descriptonEn: "x" }] }));
    await page.getByTestId("import-start").click();
    await expect(page.getByTestId("import-preview")).toBeVisible({ timeout: 20_000 });

    const row = page.getByTestId("import-perfume-perfumes[0]");
    await expect(row).toBeVisible();
    await expect(row).toContainText(dir === "ltr" ? "Draft" : "پیش‌نویس");
    await expect(row).toContainText(dir === "ltr" ? "New brand" : "برند جدید");
    await page.getByTestId("import-expand-perfumes[0]").click();
    await expect(page.getByTestId("import-req-prices")).toBeVisible();
    await expect(page.getByTestId("import-req-images")).toBeVisible();
    await expect(page.getByTestId("import-not-imported")).toContainText("perfumes[1].descriptonEn");
    await expect(page.getByTestId("import-create")).toBeEnabled();
    await expect(page.getByTestId("import-bar-text")).toContainText(dir === "ltr" ? "1 perfumes" : "۱ عطر");
  });
}

test("a file with nothing to create disables the button and says so", async ({ page }) => {
  await importer.signIn(page);
  await gotoHydrated(page, "/en/admin/import");
  await choose(page, document({ perfumes: [{ nameFa: "فقط فارسی" }] }));
  await page.getByTestId("import-start").click();
  await expect(page.getByTestId("import-preview")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("import-create")).toBeDisabled();
  await expect(page.getByTestId("import-bar-text")).toContainText("Nothing can be created from this file.");
  await expect(page.getByTestId("import-not-imported")).toContainText("perfumes[0]");
});

test("the page refuses an over-cap file before uploading and shows the error stage for a server refusal", async ({ page }) => {
  await importer.signIn(page);
  await gotoHydrated(page, "/en/admin/import");
  let uploads = 0;
  page.on("request", (req) => req.url().includes("/catalog-import/preview") && (uploads += 1));
  const big = document({ perfumes: Array.from({ length: 68 }, () => ({})) });
  await choose(page, big);
  await expect(page.getByTestId("import-problem")).toContainText("This file has 68 perfumes; the limit is 50. Split it into smaller files.");
  await expect(page.getByTestId("import-start")).toBeDisabled();
  expect(uploads).toBe(0);

  await page.getByTestId("import-cancel").click();
  await choose(page, document({ _example: "x" }));
  await page.getByTestId("import-start").click();
  await expect(page.getByTestId("import-error")).toContainText("Nothing was created");
  await expect(page.getByTestId("import-error")).toContainText("_example");
  await page.getByTestId("import-try-again").click();
  await expect(page.getByTestId("import-dropzone")).toBeVisible();
});

test("the template downloads for an importer, is refused without the permission, and uploading it unchanged names the line to delete", async ({ page }) => {
  await importer.signIn(page);
  await gotoHydrated(page, "/en/admin/import");
  await page.getByTestId("import-how").locator("summary").click();
  await expect(page.getByTestId("import-how")).toContainText("Names identify records");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("import-template").click()]);
  expect(download.suggestedFilename()).toBe("catalog-import-template.json");
  const path = await download.path();
  const text = (await import("node:fs")).readFileSync(path!, "utf8");
  expect(Object.keys(JSON.parse(text))[0]).toBe("_example");

  const head = await page.evaluate(async () => {
    const response = await fetch("/api/v1/admin/catalog-import/template");
    return { status: response.status, type: response.headers.get("content-type"), disposition: response.headers.get("content-disposition"), cache: response.headers.get("cache-control") };
  });
  expect(head).toEqual({ status: 200, type: "application/json; charset=utf-8", disposition: 'attachment; filename="catalog-import-template.json"', cache: "private, no-store" });

  await choose(page, text);
  await page.getByTestId("import-start").click();
  await expect(page.getByTestId("import-error")).toContainText("_example");
});

for (const [prefix, dir] of [["/en", "ltr"], ["", "rtl"]] as const) {
  test(`upload, preview, confirm and results (${prefix || "fa"}); the same files again create nothing`, async ({ page }) => {
    const run = `${TAG} ${dir}`;
    await importer.signIn(page);
    await gotoHydrated(page, `${prefix}/admin/import`);
    const catalog = document({ brands: [{ nameEn: `${run} Brand`, nameFa: "برند" }], scentNotes: [{ nameEn: `${run} Note`, nameFa: "نت" }], occasions: [{ nameEn: `${run} Occasion`, nameFa: "مناسبت" }] });
    await choose(page, catalog);
    await page.getByTestId("import-start").click();
    await expect(page.getByTestId("import-preview")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("import-create")).toContainText(dir === "ltr" ? "Create 3 records" : "ساخت ۳ رکورد");
    await page.getByTestId("import-create").click();

    await expect(page.getByTestId("import-results")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("import-result-created")).toContainText(dir === "ltr" ? "3" : "۳");
    await expect(page.getByTestId("import-created-list")).toContainText(`${run} Brand`);
    await expect(page.getByTestId("import-created-list").getByRole("link")).toHaveCount(3);

    await page.getByTestId("import-again").click();
    await expect(page.getByTestId("import-dropzone")).toBeVisible();
    await choose(page, catalog);
    await page.getByTestId("import-start").click();
    await expect(page.getByTestId("import-preview")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("import-create")).toBeDisabled();
    await expect(page.getByTestId("import-bar-text")).toContainText(dir === "ltr" ? "Nothing can be created from this file." : "از این فایل چیزی ساخته نمی‌شود.");
  });
}

test("a commit with a wrong or missing fingerprint is 409 import_file_changed", async ({ page }) => {
  await importer.signIn(page);
  await gotoHydrated(page, "/en");
  const commit = (parts: { name: string; body: string; filename?: string }[]) =>
    page.evaluate(async (parts) => {
      const form = new FormData();
      for (const part of parts) {
        if (part.filename) form.append(part.name, new Blob([part.body]), part.filename);
        else form.append(part.name, part.body);
      }
      const response = await fetch("/api/v1/admin/catalog-import/commit", { method: "POST", body: form });
      return { status: response.status, body: await response.json().catch(() => null) };
    }, parts);
  const changed = await commit([{ name: "catalog", body: document({ brands: [{ nameEn: `${TAG} Never` }] }), filename: "catalog.json" }, { name: "fingerprint", body: "0".repeat(64) }]);
  expect([changed.status, changed.body.data.code]).toEqual([409, "import_file_changed"]);
  const missing = await commit([{ name: "catalog", body: document({}), filename: "catalog.json" }]);
  expect([missing.status, missing.body.data.code]).toEqual([409, "import_file_changed"]);
});

test("a full catalog: a published and a draft perfume with a new brand and an image go from file to the Products list", async ({ page }) => {
  const sharp = (await import("sharp")).default;
  const picture = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#884422" } }).jpeg().toBuffer();
  const run = `${TAG} Full`;
  await importer.signIn(page);
  await gotoHydrated(page, "/en/admin/import");
  // The template's complete perfume is priced for the sizes enabled right now.
  const prices = await page.evaluate(async () => ((await (await fetch("/api/v1/admin/catalog-import/template")).json()).perfumes[0].prices ?? {}) as Record<string, number>);
  const published = Object.keys(prices).length > 0;
  const catalog = document({
    scentNotes: [{ nameEn: `${run} Note`, nameFa: "نت" }],
    occasions: [{ nameEn: `${run} Occasion`, nameFa: "مناسبت" }],
    perfumes: [
      { nameEn: `${run} Complete`, nameFa: "کامل", descriptionEn: "d", descriptionFa: "ت", brand: `${run} Brand`, notes: [`${run} Note`], occasions: [`${run} Occasion`], gender: "both", temperature: "warm", detailRows: [{ labelEn: "a", labelFa: "ا", valueEn: "b", valueFa: "ب" }], prices, images: [{ file: "full.jpg", altEn: "Alt", altFa: "متن" }] },
      { nameEn: `${run} Sketch`, nameFa: "پیش‌نویس" },
    ],
  });
  await expect(async () => {
    await page.getByTestId("import-files-input").setInputFiles([
      { name: "catalog.json", mimeType: "application/json", buffer: Buffer.from(catalog) },
      { name: "full.jpg", mimeType: "image/jpeg", buffer: picture },
    ]);
    await expect(page.getByTestId("import-selected")).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  await page.getByTestId("import-start").click();
  await expect(page.getByTestId("import-preview")).toBeVisible({ timeout: 30_000 });
  // 2 perfumes + the brand mentioned only by name + a note + an occasion.
  await expect(page.getByTestId("import-create")).toContainText("Create 5 records");
  await page.getByTestId("import-create").click();

  await expect(page.getByTestId("import-results")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("import-result-created")).toContainText("5");
  await expect(page.getByTestId("import-created-list")).toContainText(`${run} Complete`);
  await expect(page.getByTestId("import-created-list")).toContainText(`${run} Brand`);
  await expect(page.getByTestId("import-created-list")).toContainText(published ? "Published" : "Draft");

  await gotoHydrated(page, `/en/admin/products?q=${encodeURIComponent(run)}`);
  await expect(page.getByText(`${run} Complete`).first()).toBeVisible();
  await expect(page.getByText(`${run} Sketch`).first()).toBeVisible();
});
