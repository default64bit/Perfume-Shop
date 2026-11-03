// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as schema from "../../server/database/schema";
import { catalogMenuSchema } from "../../shared/schemas/catalog-menu";
import { getCatalogMenu } from "../../server/services/catalog-menu.service";
import { emptyPopularRanking, type PopularRanking } from "../../server/services/popular-ranking";

// Real-PostgreSQL contract for the menu read model, built from fixtures only (no seeded catalog).
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const suite = adminUrl ? describe : describe.skip;
const DB_NAME = `perfume_menu_test_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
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
async function size(ml: number, enabled: boolean) {
  return (await q("INSERT INTO bottle_sizes (size_ml, enabled) VALUES ($1,$2) RETURNING id", [ml, enabled]))[0].id as string;
}

interface PerfumeOptions {
  brandId: string;
  status?: "draft" | "published" | "archived";
  availability?: "available" | "unavailable";
  notes?: string[];
  image?: boolean;
  prices?: Array<[string, number]>;
  name?: string;
}
async function perfume(options: PerfumeOptions) {
  slugCounter += 1;
  const slug = `perfume-${slugCounter}`;
  const status = options.status ?? "published";
  const id = (
    await q(
      "INSERT INTO perfumes (brand_id, name_fa, name_en, description_fa, description_en, gender, temperature, availability) VALUES ($1,$2,$3,'d','d','both','warm',$4) RETURNING id",
      [options.brandId, `${options.name ?? "P"}-fa`, `${options.name ?? "P"}-en`, options.availability ?? "available"],
    )
  )[0].id as string;
  await q("INSERT INTO perfume_slugs (perfume_id, slug) VALUES ($1,$2)", [id, slug]);
  await q("UPDATE perfumes SET slug = $2, status = $3, published_at = $4 WHERE id = $1", [
    id,
    slug,
    status,
    status === "published" ? new Date() : null,
  ]);
  for (const noteId of options.notes ?? []) await q("INSERT INTO perfume_scent_notes (perfume_id, scent_note_id) VALUES ($1,$2)", [id, noteId]);
  if (options.image !== false) {
    const mediaId = await media(`perfumes/${slug}.webp`, 600, 800);
    await q("INSERT INTO perfume_images (perfume_id, media_object_id, alt_fa, alt_en, position, is_primary) VALUES ($1,$2,'a-fa','a-en',0,true)", [id, mediaId]);
  }
  for (const [sizeId, price] of options.prices ?? []) {
    await q("INSERT INTO perfume_size_prices (perfume_id, bottle_size_id, price_toman) VALUES ($1,$2,$3)", [id, sizeId, price]);
  }
  return { id, slug };
}

const ranking = (ids: string[]): PopularRanking => ({ top: async (limit) => ids.slice(0, limit) });
const menu = (rank: PopularRanking = emptyPopularRanking, locale: "fa" | "en" = "en") =>
  getCatalogMenu({ db, ranking: rank, mediaBaseUrl: BASE, locale });

suite("catalog menu read model", () => {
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
    for (const table of ["perfume_images", "perfume_scent_notes", "perfume_size_prices", "perfumes"]) {
      if (table === "perfumes") await pool.query("ALTER TABLE perfumes DISABLE TRIGGER ALL");
      await pool.query(`DELETE FROM ${table}`);
      if (table === "perfumes") await pool.query("ALTER TABLE perfumes ENABLE TRIGGER ALL");
    }
    await pool.query("DELETE FROM perfume_slugs");
    for (const table of ["brands", "scent_notes", "bottle_sizes", "media_objects"]) await pool.query(`DELETE FROM ${table}`);
    enabled = await size(50, true);
    disabled = await size(100, false);
  });

  it("returns an empty menu with 200-shaped data for an empty catalog", async () => {
    expect(await menu()).toEqual({ brands: [], notes: [], popular: [] });
  });

  it("lists only brands and notes referenced by a published perfume, ignoring drafts and archived", async () => {
    const used = await brand("Used", "استفاده");
    const draftOnly = await brand("DraftOnly", null);
    const archivedOnly = await brand("ArchivedOnly", null);
    const unreferenced = await brand("Unreferenced", null);
    const liveNote = await note("Rose", "گل رز");
    const deadNote = await note("Dead", "مرده");
    await perfume({ brandId: used, notes: [liveNote] });
    await perfume({ brandId: draftOnly, status: "draft", notes: [deadNote] });
    await perfume({ brandId: archivedOnly, status: "archived", notes: [deadNote] });
    const result = await menu();
    expect(result.brands.map((b) => b.name.en)).toEqual(["Used"]);
    expect(result.notes.map((n) => n.name.en)).toEqual(["Rose"]);
    expect(result.brands.map((b) => b.id)).not.toContain(unreferenced);
  });

  it("counts a published but unavailable perfume", async () => {
    const b = await brand("OnlyUnavailable", null);
    await perfume({ brandId: b, availability: "unavailable" });
    expect((await menu()).brands.map((x) => x.name.en)).toEqual(["OnlyUnavailable"]);
  });

  it("orders by published count desc, then localized name, then id", async () => {
    const many = await brand("Zed", "زد");
    const alpha = await brand("Alpha", "الف");
    const beta = await brand("Beta", "ب");
    await perfume({ brandId: many });
    await perfume({ brandId: many });
    await perfume({ brandId: beta });
    await perfume({ brandId: alpha });
    expect((await menu(emptyPopularRanking, "en")).brands.map((b) => b.name.en)).toEqual(["Zed", "Alpha", "Beta"]);
    // Persian ordering sorts the tied brands by their Persian names, with the count still first.
    const collator = new Intl.Collator("fa");
    const tied = [["Alpha", "الف"], ["Beta", "ب"]].sort((x, y) => collator.compare(x[1]!, y[1]!)).map(([en]) => en);
    expect((await menu(emptyPopularRanking, "fa")).brands.map((b) => b.name.en)).toEqual(["Zed", ...tied]);
  });

  it("is deterministic for identical counts, ordering equal brands by name", async () => {
    // English brand names are unique ignoring case (admin-taxonomy spec), so equal counts differ by name.
    const a = await brand("Same A", null);
    const b = await brand("Same B", null);
    await perfume({ brandId: b });
    await perfume({ brandId: a });
    const first = (await menu()).brands.map((x) => x.id);
    expect((await menu()).brands.map((x) => x.id)).toEqual(first);
    expect(first).toEqual([a, b]);
  });

  it("caps brands at 8 and notes at 10", async () => {
    const notes: string[] = [];
    for (let i = 0; i < 12; i += 1) notes.push(await note(`N${String(i).padStart(2, "0")}`, `ن${i}`));
    for (let i = 0; i < 10; i += 1) await perfume({ brandId: await brand(`B${String(i).padStart(2, "0")}`, null), notes });
    const result = await menu();
    expect(result.brands).toHaveLength(8);
    expect(result.notes).toHaveLength(10);
  });

  it("falls back to the English name for a brand without a Persian alias, and carries both locales", async () => {
    await perfume({ brandId: await brand("NoAlias", null) });
    await perfume({ brandId: await brand("WithAlias", "دارای نام") });
    const names = Object.fromEntries((await menu()).brands.map((b) => [b.name.en, b.name.fa]));
    expect(names).toEqual({ NoAlias: "NoAlias", WithAlias: "دارای نام" });
  });

  it("omits image (never null) when missing and resolves the URL from the media base", async () => {
    const withImage = await brand("Pictured", null, true);
    const without = await brand("Bare", null);
    await perfume({ brandId: withImage });
    await perfume({ brandId: without });
    const byName = Object.fromEntries((await menu()).brands.map((b) => [b.name.en, b]));
    expect(byName.Bare).toBeDefined();
    expect("image" in byName.Bare!).toBe(false);
    expect(byName.Pictured!.image).toEqual({
      url: `${BASE}/brands/Pictured.webp`,
      alt: { fa: "Pictured-fa", en: "Pictured-en" },
      width: 400,
      height: 300,
    });
  });

  it("takes perfumes only from the ranking, in ranking order, with the lowest enabled-size price", async () => {
    const b = await brand("B", null);
    const first = await perfume({ brandId: b, name: "One", prices: [[enabled, 900_000], [disabled, 100_000]] });
    const second = await perfume({ brandId: b, name: "Two", availability: "unavailable", prices: [[enabled, 1_250_000]] });
    const notRanked = await perfume({ brandId: b, name: "Three", prices: [[enabled, 5]] });
    const result = await menu(ranking([second.id, first.id]));
    expect(result.popular.map((p) => p.slug)).toEqual([second.slug, first.slug]);
    expect(result.popular.map((p) => p.slug)).not.toContain(notRanked.slug);
    expect(result.popular[0]).toMatchObject({ fromPriceToman: 1_250_000, unavailable: true, name: { fa: "Two-fa", en: "Two-en" } });
    expect(result.popular[1]).toMatchObject({ fromPriceToman: 900_000, unavailable: false });
    expect(Number.isInteger(result.popular[0]!.fromPriceToman)).toBe(true);
    expect(result.popular[0]!.image).toMatchObject({ width: 600, height: 800 });
  });

  it("never shows draft or archived perfumes even if the ranking returns them", async () => {
    const b = await brand("B", null);
    const draft = await perfume({ brandId: b, status: "draft", prices: [[enabled, 1000]] });
    const archived = await perfume({ brandId: b, status: "archived", prices: [[enabled, 1000]] });
    const live = await perfume({ brandId: b, prices: [[enabled, 1000]] });
    const result = await menu(ranking([draft.id, archived.id, live.id]));
    expect(result.popular.map((p) => p.slug)).toEqual([live.slug]);
  });

  it("drops a ranked perfume that has no image or no enabled-size price rather than half-showing it", async () => {
    const b = await brand("B", null);
    const noImage = await perfume({ brandId: b, image: false, prices: [[enabled, 1000]] });
    const noPrice = await perfume({ brandId: b, prices: [[disabled, 1000]] });
    expect((await menu(ranking([noImage.id, noPrice.id]))).popular).toEqual([]);
  });

  it("caps Popular at 6 and asks the ranking for no more than that", async () => {
    const b = await brand("B", null);
    const ids: string[] = [];
    for (let i = 0; i < 8; i += 1) ids.push((await perfume({ brandId: b, prices: [[enabled, 1000 + i]] })).id);
    let asked = 0;
    const spy: PopularRanking = { top: async (limit) => ((asked = limit), ids) };
    expect((await menu(spy)).popular).toHaveLength(6);
    expect(asked).toBe(6);
  });

  it("returns an empty Popular list with the default ranking while brands and notes still load", async () => {
    const b = await brand("B", null);
    await perfume({ brandId: b, prices: [[enabled, 1000]] });
    const result = await menu(emptyPopularRanking);
    expect(result.popular).toEqual([]);
    expect(result.brands).toHaveLength(1);
  });

  it("always satisfies the shared response schema", async () => {
    const b = await brand("B", null, true);
    const n = await note("N", "ن", true);
    const p = await perfume({ brandId: b, notes: [n], prices: [[enabled, 1000]] });
    const result = await menu(ranking([p.id]));
    expect(() => catalogMenuSchema.parse(result)).not.toThrow();
  });
});
