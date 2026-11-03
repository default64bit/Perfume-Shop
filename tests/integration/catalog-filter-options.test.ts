// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as schema from "../../server/database/schema";
import { filterOptionsSchema } from "../../shared/schemas/filter-options";
import { getFilterOptions } from "../../server/services/filter-options.service";

// Real-PostgreSQL contract for the shop filter options, built from fixtures only (no seeded catalog).
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const suite = adminUrl ? describe : describe.skip;
const DB_NAME = `perfume_filter_options_test_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
let admin: pg.Client;
let pool: pg.Pool;
let db: ReturnType<typeof drizzle<typeof schema>>;

const urlFor = (database: string) => {
  const url = new URL(adminUrl!);
  url.pathname = `/${database}`;
  return url.toString();
};
const BASE = "https://media.test/perfume-public";
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows;

let slugCounter = 0;
async function media(key: string, w = 400, h = 300) {
  return (
    await q(
      "INSERT INTO media_objects (bucket, object_key, mime_type, byte_size, width, height) VALUES ('public',$1,'image/webp',1000,$2,$3) RETURNING id",
      [key, w, h],
    )
  )[0].id as string;
}
async function brand(nameEn: string, nameFa: string | null, withImage = false) {
  const mediaId = withImage ? await media(`brands/${nameEn}.webp`) : null;
  return (
    await q(
      "INSERT INTO brands (name_en, name_fa, image_media_object_id, image_alt_fa, image_alt_en) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [nameEn, nameFa, mediaId, withImage ? `${nameEn}-fa` : null, withImage ? `${nameEn}-en` : null],
    )
  )[0].id as string;
}
async function note(nameEn: string, nameFa: string, withImage = false) {
  const mediaId = withImage ? await media(`notes/${nameEn}.webp`, 200, 200) : null;
  return (
    await q(
      "INSERT INTO scent_notes (name_fa, name_en, image_media_object_id, image_alt_fa, image_alt_en) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [nameFa, nameEn, mediaId, withImage ? "alt-fa" : null, withImage ? "alt-en" : null],
    )
  )[0].id as string;
}
async function occasion(nameEn: string, nameFa: string) {
  return (await q("INSERT INTO occasions (name_fa, name_en) VALUES ($1,$2) RETURNING id", [nameFa, nameEn]))[0].id as string;
}
async function size(ml: number, enabled: boolean) {
  return (await q("INSERT INTO bottle_sizes (size_ml, enabled) VALUES ($1,$2) RETURNING id", [ml, enabled]))[0].id as string;
}

interface PerfumeOptions {
  brandId: string;
  status?: "draft" | "published" | "archived";
  availability?: "available" | "unavailable";
  notes?: string[];
  occasions?: string[];
  prices?: Array<[string, number]>;
}
async function perfume(options: PerfumeOptions) {
  slugCounter += 1;
  const slug = `perfume-${slugCounter}`;
  const status = options.status ?? "published";
  const id = (
    await q(
      "INSERT INTO perfumes (brand_id, name_fa, name_en, description_fa, description_en, gender, temperature, availability) VALUES ($1,'P-fa','P-en','d','d','both','warm',$2) RETURNING id",
      [options.brandId, options.availability ?? "available"],
    )
  )[0].id as string;
  await q("INSERT INTO perfume_slugs (perfume_id, slug) VALUES ($1,$2)", [id, slug]);
  await q("UPDATE perfumes SET slug = $2, status = $3, published_at = $4 WHERE id = $1", [id, slug, status, status === "published" ? new Date() : null]);
  for (const noteId of options.notes ?? []) await q("INSERT INTO perfume_scent_notes (perfume_id, scent_note_id) VALUES ($1,$2)", [id, noteId]);
  for (const occasionId of options.occasions ?? []) await q("INSERT INTO perfume_occasions (perfume_id, occasion_id) VALUES ($1,$2)", [id, occasionId]);
  for (const [sizeId, price] of options.prices ?? []) {
    await q("INSERT INTO perfume_size_prices (perfume_id, bottle_size_id, price_toman) VALUES ($1,$2,$3)", [id, sizeId, price]);
  }
  return { id, slug };
}

const options = (locale: "fa" | "en" = "en") => getFilterOptions({ db, mediaBaseUrl: BASE, locale });

suite("shop filter options read model", () => {
  let enabled: string;
  let disabled: string;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE "${DB_NAME}"`);
    pool = new pg.Pool({ connectionString: urlFor(DB_NAME) });
    // The forced DROP DATABASE in teardown can terminate a connection that is still closing (57P01); without a
    // listener that error is unhandled and fails the whole run.
    pool.on("error", () => {});
    db = drizzle(pool, { schema, casing: "snake_case" });
    await migrate(db, { migrationsFolder: "server/database/migrations" });
  }, 60_000);
  afterAll(async () => {
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${DB_NAME}" WITH (FORCE)`);
    await admin?.end();
  }, 30_000);
  beforeEach(async () => {
    await pool.query("ALTER TABLE perfumes DISABLE TRIGGER ALL");
    for (const table of ["perfume_images", "perfume_scent_notes", "perfume_occasions", "perfume_size_prices", "perfumes"]) {
      await pool.query(`DELETE FROM ${table}`);
    }
    await pool.query("ALTER TABLE perfumes ENABLE TRIGGER ALL");
    await pool.query("DELETE FROM perfume_slugs");
    for (const table of ["brands", "scent_notes", "occasions", "bottle_sizes", "media_objects"]) await pool.query(`DELETE FROM ${table}`);
    enabled = await size(50, true);
    disabled = await size(100, false);
  });

  it("returns empty lists and null price bounds for an empty catalog", async () => {
    expect(await options()).toEqual({ brands: [], notes: [], occasions: [], priceBounds: { min: null, max: null } });
  });

  it("lists only entries referenced by a published perfume, ignoring drafts, archived and unreferenced ones", async () => {
    const used = await brand("Used", "استفاده");
    const draftOnly = await brand("DraftOnly", null);
    const archivedOnly = await brand("ArchivedOnly", null);
    const unreferenced = await brand("Unreferenced", null);
    const liveNote = await note("Rose", "گل رز");
    const deadNote = await note("Dead", "مرده");
    const liveOccasion = await occasion("Evening", "شب");
    const deadOccasion = await occasion("Beach", "ساحل");
    await perfume({ brandId: used, notes: [liveNote], occasions: [liveOccasion] });
    await perfume({ brandId: draftOnly, status: "draft", notes: [deadNote], occasions: [deadOccasion] });
    await perfume({ brandId: archivedOnly, status: "archived", notes: [deadNote], occasions: [deadOccasion] });
    const result = await options();
    expect(result.brands.map((b) => b.name.en)).toEqual(["Used"]);
    expect(result.notes.map((n) => n.name.en)).toEqual(["Rose"]);
    expect(result.occasions.map((o) => o.name.en)).toEqual(["Evening"]);
    expect(result.brands.map((b) => b.id)).not.toContain(unreferenced);
  });

  it("counts a published but unavailable perfume", async () => {
    const b = await brand("OnlyUnavailable", null);
    const n = await note("Musk", "مشک");
    const o = await occasion("Daily", "روزانه");
    await perfume({ brandId: b, availability: "unavailable", notes: [n], occasions: [o] });
    const result = await options();
    expect(result.brands.map((x) => x.name.en)).toEqual(["OnlyUnavailable"]);
    expect(result.notes.map((x) => x.name.en)).toEqual(["Musk"]);
    expect(result.occasions.map((x) => x.name.en)).toEqual(["Daily"]);
  });

  it("orders by published count desc, then localized name, in the requested locale", async () => {
    const many = await brand("Zed", "زد");
    const alpha = await brand("Alpha", "الف");
    const beta = await brand("Beta", "ب");
    await perfume({ brandId: many });
    await perfume({ brandId: many });
    await perfume({ brandId: beta });
    await perfume({ brandId: alpha });
    expect((await options("en")).brands.map((b) => b.name.en)).toEqual(["Zed", "Alpha", "Beta"]);
    const collator = new Intl.Collator("fa");
    const tied = [["Alpha", "الف"], ["Beta", "ب"]].sort((x, y) => collator.compare(x[1]!, y[1]!)).map(([en]) => en);
    expect((await options("fa")).brands.map((b) => b.name.en)).toEqual(["Zed", ...tied]);
  });

  it("orders notes and occasions by count as well, and is stable for identical counts", async () => {
    const b = await brand("B", null);
    const rose = await note("Rose", "گل رز");
    const oud = await note("Oud", "عود");
    const evening = await occasion("Evening", "شب");
    const daily = await occasion("Daily", "روزانه");
    await perfume({ brandId: b, notes: [rose, oud], occasions: [evening] });
    await perfume({ brandId: b, notes: [oud], occasions: [evening, daily] });
    await perfume({ brandId: b, notes: [oud], occasions: [evening] });
    const first = await options();
    expect(first.notes.map((n) => n.name.en)).toEqual(["Oud", "Rose"]);
    expect(first.occasions.map((o) => o.name.en)).toEqual(["Evening", "Daily"]);
    expect((await options()).occasions.map((o) => o.id)).toEqual(first.occasions.map((o) => o.id));
    // equal counts fall back to the localized name
    const x = await brand("Same B", null);
    const y = await brand("Same A", null);
    await perfume({ brandId: x });
    await perfume({ brandId: y });
    const tied = (await options("en")).brands.filter((brandOption) => brandOption.name.en.startsWith("Same")).map((brandOption) => brandOption.name.en);
    expect(tied).toEqual(["Same A", "Same B"]);
  });

  it("does not cap the lists", async () => {
    const notes: string[] = [];
    for (let i = 0; i < 12; i += 1) notes.push(await note(`N${String(i).padStart(2, "0")}`, `ن${i}`));
    const occasions: string[] = [];
    for (let i = 0; i < 9; i += 1) occasions.push(await occasion(`O${i}`, `م${i}`));
    for (let i = 0; i < 11; i += 1) await perfume({ brandId: await brand(`B${String(i).padStart(2, "0")}`, null), notes, occasions });
    const result = await options();
    expect(result.brands).toHaveLength(11);
    expect(result.notes).toHaveLength(12);
    expect(result.occasions).toHaveLength(9);
  });

  it("carries both locales and falls back to the English name without a Persian alias", async () => {
    await perfume({ brandId: await brand("NoAlias", null) });
    await perfume({ brandId: await brand("WithAlias", "دارای نام") });
    const names = Object.fromEntries((await options()).brands.map((b) => [b.name.en, b.name.fa]));
    expect(names).toEqual({ NoAlias: "NoAlias", WithAlias: "دارای نام" });
    const o = await occasion("Evening", "شب");
    await perfume({ brandId: await brand("Any", null), occasions: [o] });
    expect((await options()).occasions[0]!.name).toEqual({ fa: "شب", en: "Evening" });
  });

  it("omits image (never null) when missing and resolves the URL from the media base; occasions never have one", async () => {
    const withImage = await brand("Pictured", null, true);
    const without = await brand("Bare", null);
    const pictured = await note("Pictured Note", "یادداشت", true);
    await perfume({ brandId: withImage, notes: [pictured] });
    await perfume({ brandId: without });
    const result = await options();
    const byName = Object.fromEntries(result.brands.map((b) => [b.name.en, b]));
    expect("image" in byName.Bare!).toBe(false);
    expect(byName.Pictured!.image).toEqual({ url: `${BASE}/brands/Pictured.webp`, alt: { fa: "Pictured-fa", en: "Pictured-en" }, width: 400, height: 300 });
    expect(result.notes[0]!.image).toEqual({ url: `${BASE}/notes/Pictured Note.webp`, alt: { fa: "alt-fa", en: "alt-en" }, width: 200, height: 200 });
    const o = await occasion("Evening", "شب");
    await perfume({ brandId: without, occasions: [o] });
    expect("image" in (await options()).occasions[0]!).toBe(false);
  });

  it("takes the price bounds from each published perfume's lowest enabled-size price", async () => {
    const b = await brand("B", null);
    await perfume({ brandId: b, prices: [[enabled, 900_000], [disabled, 100_000]] });
    await perfume({ brandId: b, availability: "unavailable", prices: [[enabled, 1_250_000]] });
    await perfume({ brandId: b, prices: [[enabled, 300_000]] });
    const result = await options();
    expect(result.priceBounds).toEqual({ min: 300_000, max: 1_250_000 });
    expect(Number.isInteger(result.priceBounds.min)).toBe(true);
  });

  it("ignores drafts, archived perfumes and prices only in disabled sizes for the bounds", async () => {
    const b = await brand("B", null);
    await perfume({ brandId: b, status: "draft", prices: [[enabled, 1] ] });
    await perfume({ brandId: b, status: "archived", prices: [[enabled, 99_999_999]] });
    await perfume({ brandId: b, prices: [[disabled, 5]] });
    expect((await options()).priceBounds).toEqual({ min: null, max: null });
    await perfume({ brandId: b, prices: [[enabled, 700_000]] });
    expect((await options()).priceBounds).toEqual({ min: 700_000, max: 700_000 });
  });

  it("always satisfies the shared response schema", async () => {
    const b = await brand("B", null, true);
    await perfume({ brandId: b, prices: [[enabled, 1000]] });
    expect(filterOptionsSchema.safeParse(await options()).success).toBe(true);
  });
});
