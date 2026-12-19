import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as schema from "../../../server/database/schema";
import { PERMISSION_KEYS } from "../../../shared/constants/permissions";
import { normalizeSearchText } from "../../../shared/utils/search-normalize";

/**
 * Real-PostgreSQL catalog fixtures for read-model contracts. `useCatalogFixtures` registers the
 * hooks (create a throwaway database, migrate, clear catalog tables per test, drop it) and returns
 * row builders. Skipped when `TEST_DATABASE_ADMIN_URL` is unset.
 */
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
export const dbSuite = adminUrl ? describe : describe.skip;
export const MEDIA_BASE = "https://media.test/perfume-public";

export interface PerfumeOptions {
  brandId: string;
  status?: "draft" | "published" | "archived";
  availability?: "available" | "unavailable";
  gender?: "women" | "men" | "both";
  temperature?: "cold" | "warm";
  notes?: string[];
  image?: boolean;
  prices?: Array<[string, number]>;
  name?: string;
  nameFa?: string;
  nameEn?: string;
  occasions?: string[];
  publishedAt?: Date;
}

export function useCatalogFixtures() {
  const dbName = `perfume_fixture_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  let admin: pg.Client;
  let pool: pg.Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let slugCounter = 0;

  const urlFor = (database: string) => {
    const url = new URL(adminUrl!);
    url.pathname = `/${database}`;
    return url.toString();
  };
  const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE "${dbName}"`);
    pool = new pg.Pool({ connectionString: urlFor(dbName) });
    // The forced DROP DATABASE in teardown can terminate a connection that is still closing (57P01); without a
    // listener that error is unhandled and fails the whole run.
    pool.on("error", () => {});
    // Dropping the database at the end terminates any connection the pool is still closing; that is
    // expected, so it must not surface as an unhandled error (it did after concurrency tests).
    pool.on("error", () => undefined);
    db = drizzle(pool, { schema, casing: "snake_case" });
    await migrate(db, { migrationsFolder: "server/database/migrations" });
    // The permission catalog is seeded by the app; admin attention items name a permission by foreign key, so the keys exist here too.
    for (const key of PERMISSION_KEYS) await pool.query("INSERT INTO permissions (key) VALUES ($1) ON CONFLICT DO NOTHING", [key]);
  }, 60_000);
  afterAll(async () => {
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await admin?.end();
  }, 30_000);
  beforeEach(async () => {
    // Blog articles restrict perfume, category, and media deletes; clear them before catalog/media cleanup.
    await pool.query("DELETE FROM blog_articles");
    await pool.query("DELETE FROM blog_categories");
    // Orders are only created by tests that need an order line; their history table is append-only by trigger.
    for (const table of ["order_state_history", "order_items", "orders"]) {
      await pool.query(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await pool.query(`DELETE FROM ${table}`);
      await pool.query(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
    await pool.query("ALTER TABLE perfumes DISABLE TRIGGER ALL");
    for (const table of ["reviews", "faqs", "favorites", "perfume_images", "perfume_occasions", "perfume_scent_notes", "perfume_size_prices", "perfumes"]) {
      await pool.query(`DELETE FROM ${table}`);
    }
    await pool.query("ALTER TABLE perfumes ENABLE TRIGGER ALL");
    await pool.query("DELETE FROM perfume_slugs");
    // The audit table is append-only by trigger; the throwaway database is cleared the same way perfumes are.
    await pool.query("ALTER TABLE admin_audit_events DISABLE TRIGGER ALL");
    await pool.query("DELETE FROM admin_audit_events");
    await pool.query("ALTER TABLE admin_audit_events ENABLE TRIGGER ALL");
    // The About record names its hero image and last editor by restricting references.
    await pool.query("UPDATE shop_about SET hero_image_media_object_id = NULL, hero_image_alt_fa = NULL, hero_image_alt_en = NULL, updated_by = NULL");
    // Targets restrict brand, note and occasion deletes, and a Promotion image restricts the media row.
    await pool.query("DELETE FROM promotions");
    for (const table of ["brands", "scent_notes", "occasions", "bottle_sizes", "media_objects"]) await pool.query(`DELETE FROM ${table}`);
    await pool.query("DELETE FROM users"); // after media_objects: uploads reference their uploader
  });

  async function media(key: string, w = 400, h = 300) {
    return (
      await q(
        "INSERT INTO media_objects (bucket, object_key, mime_type, byte_size, width, height) VALUES ('public',$1,'image/webp',1000,$2,$3) RETURNING id",
        [key, w, h],
      )
    )[0].id as string;
  }
  async function brand(nameEn: string, nameFa: string | null = null) {
    return (
      await q("INSERT INTO brands (name_en, name_fa, search_text) VALUES ($1,$2,$3) RETURNING id", [nameEn, nameFa, normalizeSearchText(`${nameEn} ${nameFa ?? ""}`)])
    )[0].id as string;
  }
  async function note(nameEn: string, nameFa: string, withImage = false) {
    const mediaId = withImage ? await media(`notes/${nameEn}.webp`, 200, 200) : null;
    return (
      await q(
        "INSERT INTO scent_notes (name_fa, name_en, image_media_object_id, image_alt_fa, image_alt_en, search_text) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
        [nameFa, nameEn, mediaId, withImage ? "alt-fa" : null, withImage ? "alt-en" : null, normalizeSearchText(`${nameEn} ${nameFa}`)],
      )
    )[0].id as string;
  }
  async function faq(position: number, n: string) {
    return (
      await q(
        "INSERT INTO faqs (position, question_fa, question_en, answer_fa, answer_en) VALUES ($1,$2,$3,$4,$5) RETURNING id",
        [position, `پرسش ${n}`, `Question ${n}`, `پاسخ ${n}`, `Answer ${n}`],
      )
    )[0].id as string;
  }
  async function occasion(nameEn: string, nameFa: string) {
    return (
      await q("INSERT INTO occasions (name_en, name_fa, search_text) VALUES ($1,$2,$3) RETURNING id", [nameEn, nameFa, normalizeSearchText(`${nameEn} ${nameFa}`)])
    )[0].id as string;
  }
  let phoneCounter = 0;
  async function user(status: "active" | "disabled" = "active") {
    phoneCounter += 1;
    const phone = `+98912${String(1000000 + phoneCounter).slice(-7)}`;
    return (await q("INSERT INTO users (phone_e164, phone_verified_at, status) VALUES ($1, now(), $2) RETURNING id", [phone, status]))[0].id as string;
  }
  async function size(ml: number, enabled: boolean) {
    return (await q("INSERT INTO bottle_sizes (size_ml, enabled) VALUES ($1,$2) RETURNING id", [ml, enabled]))[0].id as string;
  }
  async function perfume(options: PerfumeOptions) {
    slugCounter += 1;
    const slug = `perfume-${slugCounter}`;
    const status = options.status ?? "published";
    const nameFa = options.nameFa ?? `${options.name ?? "P"}-fa`;
    const nameEn = options.nameEn ?? `${options.name ?? "P"}-en`;
    const id = (
      await q(
        "INSERT INTO perfumes (brand_id, name_fa, name_en, description_fa, description_en, gender, temperature, availability, search_text) VALUES ($1,$2,$3,'d','d',$4,$5,$6,$7) RETURNING id",
        [
          options.brandId,
          nameFa,
          nameEn,
          options.gender ?? "both",
          options.temperature ?? "warm",
          options.availability ?? "available",
          normalizeSearchText(`${nameFa} ${nameEn}`),
        ],
      )
    )[0].id as string;
    await q("INSERT INTO perfume_slugs (perfume_id, slug) VALUES ($1,$2)", [id, slug]);
    await q("UPDATE perfumes SET slug = $2, status = $3, published_at = $4 WHERE id = $1", [
      id,
      slug,
      status,
      status === "published" ? (options.publishedAt ?? new Date()) : null,
    ]);
    for (const noteId of options.notes ?? []) await q("INSERT INTO perfume_scent_notes (perfume_id, scent_note_id) VALUES ($1,$2)", [id, noteId]);
    for (const occasionId of options.occasions ?? []) await q("INSERT INTO perfume_occasions (perfume_id, occasion_id) VALUES ($1,$2)", [id, occasionId]);
    if (options.image !== false) {
      const mediaId = await media(`perfumes/${slug}.webp`, 600, 800);
      await q("INSERT INTO perfume_images (perfume_id, media_object_id, alt_fa, alt_en, position, is_primary) VALUES ($1,$2,'a-fa','a-en',0,true)", [id, mediaId]);
    }
    for (const [sizeId, price] of options.prices ?? []) {
      await q("INSERT INTO perfume_size_prices (perfume_id, bottle_size_id, price_toman) VALUES ($1,$2,$3)", [id, sizeId, price]);
    }
    return { id, slug };
  }

  return { get db() { return db; }, q, media, brand, note, size, perfume, faq, user, occasion };
}
