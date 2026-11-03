// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as schema from "../../server/database/schema";
import { perfumeDetailSchema } from "../../shared/schemas/perfume-detail";
import { getPerfumeDetail } from "../../server/services/catalog-detail.service";

// Real-PostgreSQL contract for the public perfume detail, built from fixtures only.
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const suite = adminUrl ? describe : describe.skip;
const DB_NAME = `perfume_catalog_detail_test_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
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

async function media(key: string, w = 600, h = 800) {
  return (
    await q("INSERT INTO media_objects (bucket, object_key, mime_type, byte_size, width, height) VALUES ('public',$1,'image/webp',1000,$2,$3) RETURNING id", [key, w, h])
  )[0].id as string;
}
const brand = async (nameEn: string, nameFa: string | null = null) =>
  (await q("INSERT INTO brands (name_en, name_fa) VALUES ($1,$2) RETURNING id", [nameEn, nameFa]))[0].id as string;
const note = async (nameEn: string, nameFa: string) =>
  (await q("INSERT INTO scent_notes (name_fa, name_en) VALUES ($1,$2) RETURNING id", [nameFa, nameEn]))[0].id as string;
const occasion = async (nameEn: string, nameFa: string) =>
  (await q("INSERT INTO occasions (name_fa, name_en) VALUES ($1,$2) RETURNING id", [nameFa, nameEn]))[0].id as string;
const size = async (ml: number, enabled: boolean) =>
  (await q("INSERT INTO bottle_sizes (size_ml, enabled) VALUES ($1,$2) RETURNING id", [ml, enabled]))[0].id as string;

let counter = 0;
interface PerfumeOptions {
  brandId: string;
  slug?: string;
  status?: "draft" | "published" | "archived";
  availability?: "available" | "unavailable";
  notes?: string[];
  occasions?: string[];
  prices?: Array<[string, number]>;
}
async function perfume(o: PerfumeOptions) {
  counter += 1;
  const slug = o.slug ?? `perfume-${String(counter).padStart(3, "0")}`;
  const status = o.status ?? "published";
  const id = (
    await q(
      "INSERT INTO perfumes (brand_id, name_fa, name_en, description_fa, description_en, gender, temperature, availability) VALUES ($1,$2,$3,$4,$5,'both','warm',$6) RETURNING id",
      [o.brandId, `عطر ${counter}`, `Perfume ${counter}`, "توضیح\nدو", "Line one\nLine two", o.availability ?? "available"],
    )
  )[0].id as string;
  await q("INSERT INTO perfume_slugs (perfume_id, slug) VALUES ($1,$2)", [id, slug]);
  await q("UPDATE perfumes SET slug = $2, status = $3, published_at = $4 WHERE id = $1", [id, slug, status, status === "published" ? new Date() : null]);
  for (const noteId of o.notes ?? []) await q("INSERT INTO perfume_scent_notes (perfume_id, scent_note_id) VALUES ($1,$2)", [id, noteId]);
  for (const occasionId of o.occasions ?? []) await q("INSERT INTO perfume_occasions (perfume_id, occasion_id) VALUES ($1,$2)", [id, occasionId]);
  for (const [sizeId, price] of o.prices ?? []) {
    await q("INSERT INTO perfume_size_prices (perfume_id, bottle_size_id, price_toman) VALUES ($1,$2,$3)", [id, sizeId, price]);
  }
  return { id, slug };
}
async function image(perfumeId: string, key: string, position: number, isPrimary: boolean) {
  const mediaId = await media(key);
  await q("INSERT INTO perfume_images (perfume_id, media_object_id, alt_fa, alt_en, position, is_primary) VALUES ($1,$2,$3,$4,$5,$6)", [
    perfumeId,
    mediaId,
    `fa-${key}`,
    `en-${key}`,
    position,
    isPrimary,
  ]);
}
async function detailRow(perfumeId: string, position: number, label: string) {
  await q("INSERT INTO perfume_detail_rows (perfume_id, position, label_fa, value_fa, label_en, value_en) VALUES ($1,$2,$3,'v',$3,'v')", [perfumeId, position, label]);
}
let phoneCounter = 0;
async function review(perfumeId: string, ranking: number, status: "pending" | "verified" | "rejected" | "hidden") {
  phoneCounter += 1;
  const userId = (await q("INSERT INTO users (phone_e164, phone_verified_at) VALUES ($1, now()) RETURNING id", [`+98913${String(phoneCounter).padStart(7, "0")}`]))[0].id as string;
  await q(
    "INSERT INTO reviews (user_id, perfume_id, ranking, body, status, verified_at, moderation_reason) VALUES ($1,$2,$3,'text',$4,$5,$6)",
    [userId, perfumeId, ranking, status, status === "verified" ? new Date() : null, status === "rejected" || status === "hidden" ? "r" : null],
  );
}

const detail = (slug: string) => getPerfumeDetail({ db, mediaBaseUrl: BASE, slug });
const notFound = { statusCode: 404, data: { code: "not_found" } };

suite("public perfume detail", () => {
  let s10: string;
  let s30: string;
  let off: string;
  let b: string;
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
    await pool.query("DELETE FROM reviews");
    await pool.query("DELETE FROM users");
    await pool.query("ALTER TABLE perfumes DISABLE TRIGGER ALL");
    for (const table of ["perfume_images", "perfume_detail_rows", "perfume_scent_notes", "perfume_occasions", "perfume_size_prices", "perfumes"]) {
      await pool.query(`DELETE FROM ${table}`);
    }
    await pool.query("ALTER TABLE perfumes ENABLE TRIGGER ALL");
    await pool.query("DELETE FROM perfume_slugs");
    for (const table of ["brands", "scent_notes", "occasions", "bottle_sizes", "media_objects"]) await pool.query(`DELETE FROM ${table}`);
    s10 = await size(10, true);
    s30 = await size(30, true);
    off = await size(100, false);
    b = await brand("Chanel", "شانل");
  });

  it("returns the full payload with both locales", async () => {
    const rose = await note("Rose", "گل رز");
    const day = await occasion("Daily", "روزانه");
    const p = await perfume({ brandId: b, slug: "royal", notes: [rose], occasions: [day], prices: [[s10, 180_000]] });
    await image(p.id, "a.webp", 0, true);
    const result = await detail("royal");
    expect(perfumeDetailSchema.safeParse(result).success).toBe(true);
    expect(result).toEqual({
      id: p.id,
      slug: "royal",
      name: { fa: expect.stringContaining("عطر"), en: expect.stringContaining("Perfume") },
      description: { fa: "توضیح\nدو", en: "Line one\nLine two" },
      brand: { fa: "شانل", en: "Chanel" },
      gender: "both",
      temperature: "warm",
      notes: [{ id: rose, name: { fa: "گل رز", en: "Rose" } }],
      occasions: [{ id: day, name: { fa: "روزانه", en: "Daily" } }],
      detailRows: [],
      images: [{ url: `${BASE}/a.webp`, alt: { fa: "fa-a.webp", en: "en-a.webp" }, width: 600, height: 800 }],
      sizes: [{ ml: 10, priceToman: 180_000, listPriceToman: 180_000 }],
      promotion: null,
      unavailable: false,
      rating: { average: null, count: 0 },
    });
  });

  it("answers a historical slug with the canonical slug", async () => {
    const p = await perfume({ brandId: b, slug: "oud-royal" });
    await q("UPDATE perfume_slugs SET is_current = false WHERE perfume_id = $1", [p.id]);
    await q("INSERT INTO perfume_slugs (perfume_id, slug) VALUES ($1,'royal-oud')", [p.id]);
    await q("ALTER TABLE perfumes DISABLE TRIGGER ALL");
    await q("UPDATE perfumes SET slug = 'royal-oud' WHERE id = $1", [p.id]);
    await q("ALTER TABLE perfumes ENABLE TRIGGER ALL");
    expect((await detail("oud-royal")).slug).toBe("royal-oud");
    expect((await detail("royal-oud")).slug).toBe("royal-oud");
  });

  it("answers an identical 404 for archived, draft, unknown and malformed slugs", async () => {
    await perfume({ brandId: b, slug: "gone", status: "archived" });
    await perfume({ brandId: b, slug: "wip", status: "draft" });
    const errors = [];
    for (const slug of ["gone", "wip", "never-existed", "Not A Slug!"]) {
      errors.push(await detail(slug).catch((error) => error));
    }
    for (const error of errors) expect(error).toMatchObject(notFound);
    expect(new Set(errors.map((error) => JSON.stringify({ s: error.statusCode, m: error.statusMessage, d: error.data }))).size).toBe(1);
  });

  it("lists only enabled sizes, ascending", async () => {
    await perfume({ brandId: b, slug: "sizes", prices: [[s30, 300_000], [off, 50_000], [s10, 100_000]] });
    expect((await detail("sizes")).sizes).toEqual([
      { ml: 10, priceToman: 100_000, listPriceToman: 100_000 },
      { ml: 30, priceToman: 300_000, listPriceToman: 300_000 },
    ]);
  });

  it("flags an unavailable perfume and still serves it", async () => {
    await perfume({ brandId: b, slug: "sold-out", availability: "unavailable" });
    expect((await detail("sold-out")).unavailable).toBe(true);
  });

  it("summarises only verified reviews at full precision", async () => {
    const none = await perfume({ brandId: b, slug: "unrated" });
    await review(none.id, 5, "pending");
    await review(none.id, 1, "rejected");
    await review(none.id, 1, "hidden");
    expect((await detail("unrated")).rating).toEqual({ average: null, count: 0 });

    const rated = await perfume({ brandId: b, slug: "rated" });
    for (const ranking of [5, 4, 4]) await review(rated.id, ranking, "verified");
    await review(rated.id, 1, "pending");
    const { rating } = await detail("rated");
    expect(rating.count).toBe(3);
    expect(rating.average).toBeCloseTo(13 / 3, 12);
    expect(rating.average).not.toBe(4.3);
  });

  it("puts the primary image first, then the others in saved order", async () => {
    const p = await perfume({ brandId: b, slug: "gallery" });
    await image(p.id, "second.webp", 1, false);
    await image(p.id, "primary.webp", 2, true);
    await image(p.id, "first.webp", 0, false);
    expect((await detail("gallery")).images.map((i) => i.url.split("/").pop())).toEqual(["primary.webp", "first.webp", "second.webp"]);
  });

  it("returns detail rows in their configured order", async () => {
    const p = await perfume({ brandId: b, slug: "rows" });
    await detailRow(p.id, 2, "Third");
    await detailRow(p.id, 0, "First");
    await detailRow(p.id, 1, "Second");
    expect((await detail("rows")).detailRows.map((r) => r.label.en)).toEqual(["First", "Second", "Third"]);
  });

  it("orders notes by published-perfume count, then name, then id; occasions by name", async () => {
    const common = await note("Zest", "زست");
    const alpha = await note("Amber", "عنبر");
    const beta = await note("Bergamot", "برگاموت");
    const winter = await occasion("Winter", "زمستان");
    const autumn = await occasion("Autumn", "پاییز");
    await perfume({ brandId: b, slug: "other-1", notes: [common] });
    await perfume({ brandId: b, slug: "other-2", notes: [common] });
    await perfume({ brandId: b, slug: "other-draft", status: "draft", notes: [alpha] });
    await perfume({ brandId: b, slug: "target", notes: [beta, alpha, common], occasions: [winter, autumn] });
    const result = await detail("target");
    expect(result.notes.map((n) => n.name.en)).toEqual(["Zest", "Amber", "Bergamot"]);
    expect(result.occasions.map((o) => o.name.en)).toEqual(["Autumn", "Winter"]);
  });
});
