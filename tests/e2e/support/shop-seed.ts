import pg from "pg";
import { normalizeSearchText } from "../../../shared/utils/search-normalize";

/**
 * Seeds only the rows the shop e2e needs (two brands, three notes, an occasion, one enabled size, and
 * `count` published perfumes with images and prices, a few of them unavailable) and removes exactly those rows
 * afterwards, so it can run against a dev database without touching other data. Media is served by
 * the spec through `page.route`; the server under test must run with
 * `NUXT_PUBLIC_MEDIA_BASE_URL=http://media.e2e.test` (see `landing-seed.ts`), or `E2E_MEDIA_ORIGIN` must
 * name the origin of the media base URL the server under test was started with.
 */
export const SHOP_MEDIA_ORIGIN = process.env.E2E_MEDIA_ORIGIN ?? "http://media.e2e.test";
const PREFIX = "e2e-shop";

/**
 * Facets by perfume index (0 is the newest): gender cycles women, men, both; every fifth perfume is
 * unavailable; brand 1 for even indexes and brand 2 for odd; temperature warm for even and cold for
 * odd; every perfume has Amber and Cedar, every fourth also Vanilla; every third has the Evening
 * occasion; prices are 150,000 + 5,000 per index (150,000 to 295,000 for 30 perfumes).
 */
export interface ShopSeed {
  /** Slugs from newest to oldest (the default order). */
  slugs: string[];
  names: { en: string; fa: string }[];
  brands: { en: string; fa: string }[];
  notes: { en: string; fa: string }[];
  occasion: { en: string; fa: string };
  cleanup: () => Promise<void>;
}

const GENDERS = ["women", "men", "both"] as const;

export async function seedShopData(connectionString: string, count = 30): Promise<ShopSeed> {
  const pool = new pg.Pool({ connectionString });
  const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];
  const created = { perfumes: [] as string[], media: [] as string[], notes: [] as string[], brands: [] as string[], sizes: [] as string[], occasions: [] as string[] };

  const cleanup = async () => {
    const ids = created.perfumes;
    if (ids.length) {
      for (const table of ["perfume_images", "perfume_size_prices", "perfume_scent_notes", "perfume_occasions"]) await q(`DELETE FROM ${table} WHERE perfume_id = ANY($1)`, [ids]);
      // A perfume and its slug row reference each other (RESTRICT): back to a slugless draft first.
      await q("UPDATE perfumes SET status = 'draft', published_at = NULL, slug = NULL WHERE id = ANY($1)", [ids]);
      await q("DELETE FROM perfume_slugs WHERE perfume_id = ANY($1)", [ids]);
      await q("DELETE FROM perfumes WHERE id = ANY($1)", [ids]);
    }
    if (created.media.length) await q("DELETE FROM media_objects WHERE id = ANY($1)", [created.media]);
    if (created.occasions.length) await q("DELETE FROM occasions WHERE id = ANY($1)", [created.occasions]);
    if (created.notes.length) await q("DELETE FROM scent_notes WHERE id = ANY($1)", [created.notes]);
    if (created.brands.length) await q("DELETE FROM brands WHERE id = ANY($1)", [created.brands]);
    if (created.sizes.length) await q("DELETE FROM bottle_sizes WHERE id = ANY($1)", [created.sizes]);
    await pool.end();
  };

  try {
    const sizeId = (await q("INSERT INTO bottle_sizes (size_ml, enabled) VALUES (7776, true) RETURNING id"))[0]!.id as string;
    created.sizes.push(sizeId);
    const brands = [
      { en: "Shop E2E", fa: "شاپ ای‌تو‌ای" },
      { en: "Shop E2E Two", fa: "شاپ ای‌تو‌ای دو" },
    ];
    const brandIds: string[] = [];
    for (const brand of brands) {
      const id = (await q("INSERT INTO brands (name_en, name_fa, search_text) VALUES ($1,$2,$3) RETURNING id", [brand.en, brand.fa, normalizeSearchText(`${brand.en} ${brand.fa}`)]))[0]!.id as string;
      brandIds.push(id);
    }
    created.brands.push(...brandIds);
    const notes = [
      { en: "Amber", fa: "عنبر" },
      { en: "Cedar", fa: "سدر" },
      { en: "Vanilla", fa: "وانیل" },
    ];
    const noteIds: string[] = [];
    for (const note of notes) {
      const id = (await q("INSERT INTO scent_notes (name_en, name_fa, search_text) VALUES ($1,$2,$3) RETURNING id", [note.en, note.fa, normalizeSearchText(`${note.en} ${note.fa}`)]))[0]!.id as string;
      noteIds.push(id);
    }
    created.notes.push(...noteIds);
    const occasion = { en: "Evening", fa: "شب" };
    const occasionId = (await q("INSERT INTO occasions (name_en, name_fa, search_text) VALUES ($1,$2,$3) RETURNING id", [occasion.en, occasion.fa, normalizeSearchText(`${occasion.en} ${occasion.fa}`)]))[0]!.id as string;
    created.occasions.push(occasionId);

    const slugs: string[] = [];
    const names: { en: string; fa: string }[] = [];
    for (let index = 0; index < count; index += 1) {
      const nameEn = `Shop Scent ${String(index + 1).padStart(2, "0")}`;
      const nameFa = `عطر فروشگاه ${index + 1}`;
      const slug = `${PREFIX}-${String(index + 1).padStart(2, "0")}`;
      // Index 0 is the newest; every fifth perfume is unavailable.
      const unavailable = index % 5 === 4;
      const id = (
        await q(
          "INSERT INTO perfumes (brand_id, name_fa, name_en, description_fa, description_en, gender, temperature, availability, search_text) VALUES ($1,$2,$3,'d','d',$4,$5,$6,$7) RETURNING id",
          [brandIds[index % 2], nameFa, nameEn, GENDERS[index % 3], index % 2 === 0 ? "warm" : "cold", unavailable ? "unavailable" : "available", normalizeSearchText(`${nameFa} ${nameEn}`)],
        )
      )[0]!.id as string;
      created.perfumes.push(id);
      await q("INSERT INTO perfume_slugs (perfume_id, slug) VALUES ($1,$2)", [id, slug]);
      await q("UPDATE perfumes SET slug = $2, status = 'published', published_at = now() - ($3 || ' minutes')::interval WHERE id = $1", [id, slug, String(10 + index)]);
      await q("INSERT INTO perfume_scent_notes (perfume_id, scent_note_id) VALUES ($1,$2), ($1,$3)", [id, noteIds[0], noteIds[1]]);
      if (index % 4 === 0) await q("INSERT INTO perfume_scent_notes (perfume_id, scent_note_id) VALUES ($1,$2)", [id, noteIds[2]]);
      if (index % 3 === 0) await q("INSERT INTO perfume_occasions (perfume_id, occasion_id) VALUES ($1,$2)", [id, occasionId]);
      const mediaId = (
        await q("INSERT INTO media_objects (bucket, object_key, mime_type, byte_size, width, height) VALUES ('public',$1,'image/webp',500,600,800) RETURNING id", [`${PREFIX}/p${index + 1}.webp`])
      )[0]!.id as string;
      created.media.push(mediaId);
      await q("INSERT INTO perfume_images (perfume_id, media_object_id, alt_fa, alt_en, position, is_primary) VALUES ($1,$2,$3,$4,0,true)", [id, mediaId, `تصویر ${nameFa}`, `${nameEn} bottle`]);
      await q("INSERT INTO perfume_size_prices (perfume_id, bottle_size_id, price_toman) VALUES ($1,$2,$3)", [id, sizeId, 150_000 + index * 5_000]);
      slugs.push(slug);
      names.push({ en: nameEn, fa: nameFa });
    }
    return { slugs, names, brands, notes, occasion, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}
