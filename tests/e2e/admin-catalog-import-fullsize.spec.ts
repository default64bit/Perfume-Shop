import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { promisify } from "node:util";
import dotenv from "dotenv";
import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The full-size measurement of the catalog import (admin-catalog-import spec "Caps"): 50 perfumes, 150 image files,
// 100 taxonomy entries and a body close to the 96 MiB cap, previewed and committed end to end against the running
// dev app, with the wall-clock time of each and the peak memory of the app container. It is a measurement, not a
// regression test, so it only runs when IMPORT_FULLSIZE=1 (it writes 50 perfumes and 100 records, removed afterwards).
//   IMPORT_FULLSIZE=1 pnpm exec playwright test tests/e2e/admin-catalog-import-fullsize.spec.ts
dotenv.config({ quiet: true });
test.skip(process.env.IMPORT_FULLSIZE !== "1", "set IMPORT_FULLSIZE=1 to measure a full-size import");
test.setTimeout(10 * 60_000);

const run = promisify(execFile);
const CONTAINER = process.env.IMPORT_CONTAINER ?? "perfume-shop-app-1";
const TAG = `Full ${Date.now()}`;
let importer: AdminAccount;
let pool: pg.Pool;

test.beforeAll(async () => {
  importer = await createAdminAccount("+989125550195", { permissions: ["view-products", "import-catalog"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
});
test.afterAll(async () => {
  if (pool) {
    // Everything this measurement made carries the "Full " name prefix and the importer as uploader.
    const ids = (await pool.query("SELECT id FROM perfumes WHERE name_en LIKE 'Full %'")).rows.map((row) => row.id as string);
    await pool.query("UPDATE perfumes SET status = 'draft', published_at = NULL, slug = NULL WHERE id = ANY($1)", [ids]);
    for (const table of ["perfume_detail_rows", "perfume_images", "perfume_occasions", "perfume_scent_notes", "perfume_size_prices", "perfume_slugs", "catalog_events"]) {
      await pool.query(`DELETE FROM ${table} WHERE perfume_id = ANY($1)`, [ids]).catch(() => undefined);
    }
    await pool.query("DELETE FROM perfumes WHERE id = ANY($1)", [ids]);
    for (const table of ["brands", "scent_notes", "occasions"]) await pool.query(`DELETE FROM ${table} WHERE name_en LIKE 'Full %'`);
    await pool.query("DELETE FROM media_objects WHERE uploaded_by_user_id IN (SELECT id FROM users WHERE phone_e164 = '+989125550195')");
    await pool.end();
  }
  await importer?.cleanup();
});

/** The container's memory in MiB, sampled until stopped; the peak is what is reported. */
function sampleMemory() {
  let peak = 0;
  let running = true;
  const loop = (async () => {
    while (running) {
      const { stdout } = await run("docker", ["stats", "--no-stream", "--format", "{{.MemUsage}}", CONTAINER]).catch(() => ({ stdout: "" }));
      const used = /([\d.]+)\s*(MiB|GiB)/.exec(stdout.split("/")[0] ?? "");
      if (used) peak = Math.max(peak, Number(used[1]) * (used[2] === "GiB" ? 1024 : 1));
    }
  })();
  return { stop: async () => ((running = false), await loop, peak) };
}

test("a full-size file is previewed and committed within the deadline", async ({ page }) => {
  const sharp = (await import("sharp")).default;
  await importer.signIn(page);
  await gotoHydrated(page, "/en/admin/import");
  const prices = await page.evaluate(async () => ((await (await fetch("/api/v1/admin/catalog-import/template")).json()).perfumes[0].prices ?? {}) as Record<string, number>);

  // 150 distinct image files of about 0.6 MiB of incompressible noise: 20 brand logos and 130 perfume pictures.
  const SIDE = 880;
  const files: { name: string; buffer: Buffer }[] = [];
  for (let i = 0; i < 150; i += 1) {
    const buffer = await sharp(randomBytes(SIDE * SIDE * 3), { raw: { width: SIDE, height: SIDE, channels: 3 } }).jpeg({ quality: 88 }).toBuffer();
    files.push({ name: `img/${i}.jpg`, buffer });
  }
  const imageBytes = files.reduce((sum, file) => sum + file.buffer.byteLength, 0);

  const brands = Array.from({ length: 40 }, (_, i) => ({ nameEn: `${TAG} Brand ${i}`, nameFa: `برند ${i}`, ...(i < 20 ? { image: { file: `img/${i}.jpg`, altEn: "logo", altFa: "لوگو" } } : {}) }));
  const scentNotes = Array.from({ length: 30 }, (_, i) => ({ nameEn: `${TAG} Note ${i}`, nameFa: `نت ${i}` }));
  const occasions = Array.from({ length: 30 }, (_, i) => ({ nameEn: `${TAG} Occasion ${i}`, nameFa: `مناسبت ${i}` }));
  const perfumes = Array.from({ length: 50 }, (_, i) => ({
    nameEn: `${TAG} Perfume ${i}`, nameFa: `عطر ${i}`, descriptionEn: "A description.", descriptionFa: "توضیح.",
    brand: `${TAG} Brand ${i % 40}`, notes: [`${TAG} Note ${i % 30}`, `${TAG} Note ${(i + 1) % 30}`], occasions: [`${TAG} Occasion ${i % 30}`],
    gender: "both", temperature: "warm", prices,
    detailRows: [{ labelEn: "Longevity", labelFa: "ماندگاری", valueEn: "Long", valueFa: "زیاد" }],
    images: [20 + i, 70 + i, 120 + (i % 30)].slice(0, i < 30 ? 3 : 2).map((n) => ({ file: `img/${n}.jpg`, altEn: "bottle", altFa: "بطری" })),
  }));
  const catalog = JSON.stringify({ format: "perfume-shop-catalog", version: 1, brands, scentNotes, occasions, perfumes });
  const parts = (extra: Record<string, string> = {}) => ({
    catalog: { name: "catalog.json", mimeType: "application/json", buffer: Buffer.from(catalog) },
    ...Object.fromEntries(files.map((file) => [file.name, { name: file.name, mimeType: "image/jpeg", buffer: file.buffer }])),
    ...extra,
  });
  const origin = new URL(page.url()).origin;
  const headers = { origin };
  console.log(`MEASURE body ≈ ${((imageBytes + catalog.length) / 1024 / 1024).toFixed(1)} MiB, ${files.length} images, ${brands.length + scentNotes.length + occasions.length} taxonomy entries, ${perfumes.length} perfumes, ${Object.keys(prices).length} enabled sizes`);

  const memory = sampleMemory();
  let started = Date.now();
  const preview = await page.context().request.post("/api/v1/admin/catalog-import/preview", { headers, multipart: parts(), timeout: 5 * 60_000 });
  const previewMs = Date.now() - started;
  expect(preview.status()).toBe(200);
  const previewBody = await preview.json();
  console.log(`MEASURE preview ${(previewMs / 1000).toFixed(1)} s, to create ${JSON.stringify(previewBody.toCreate)}`);

  started = Date.now();
  const commit = await page.context().request.post("/api/v1/admin/catalog-import/commit", { headers, multipart: { ...parts(), fingerprint: previewBody.fingerprint }, timeout: 5 * 60_000 });
  const commitMs = Date.now() - started;
  const peak = await memory.stop();
  expect(commit.status()).toBe(200);
  const results = await commit.json();
  console.log(`MEASURE commit ${(commitMs / 1000).toFixed(1)} s, totals ${JSON.stringify(results.totals)}, peak container memory ≈ ${peak.toFixed(0)} MiB`);
  expect(results.totals.failed).toBe(0);
  expect(results.totals.notAttempted).toBe(0);
  expect(results.totals.created).toBe(previewBody.toCreate.total);
  expect(commitMs).toBeLessThan(4 * 60_000);
});
