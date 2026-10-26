import pg from "pg";
import { normalizeSearchText } from "../../../shared/utils/search-normalize";

/**
 * Seeds only the rows the landing e2e needs (a brand, notes, an occasion, twelve perfumes with
 * images and prices, two FAQs) and removes exactly those rows afterwards, so it can run against a
 * dev database without touching other data. Media is served by the spec through `page.route` (the
 * object keys end in `.webp` to satisfy the allowed-mime check; the bytes served are an SVG), so
 * the server under test must run with `NUXT_PUBLIC_MEDIA_BASE_URL=http://media.e2e.test`.
 */
export const MEDIA_ORIGIN = "http://media.e2e.test";
const PREFIX = "e2e-landing";

export interface SeededPerfume {
  id: string;
  slug: string;
  nameEn: string;
  nameFa: string;
}
export interface LandingSeed {
  perfumes: SeededPerfume[];
  noteIds: string[];
  faqIds: string[];
  cleanup: () => Promise<void>;
  query: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
}

const PERFUMES: [string, string, "women" | "men" | "both", "cold" | "warm", boolean][] = [
  ["Rose Water", "گلاب", "women", "warm", false],
  ["Night Oud", "عود شب", "men", "cold", false],
  ["Lemon Leaf", "برگ لیمو", "both", "warm", false],
  ["Mint Rain", "باران نعنا", "both", "cold", false],
  ["Soft Vanilla", "وانیل نرم", "women", "warm", false],
  ["White Jasmine", "یاس سفید", "women", "cold", false],
  ["Amber Smoke", "دود عنبر", "men", "warm", true],
  ["Bergamot Hour", "ساعت برگاموت", "both", "warm", false],
  ["Cedar Dawn", "سپیده سدر", "men", "cold", false],
  ["Fig Garden", "باغ انجیر", "women", "warm", false],
  ["Iris Silk", "ابریشم زنبق", "women", "cold", false],
  ["Saffron Road", "جادهٔ زعفران", "both", "warm", false],
];

export async function seedLandingData(connectionString: string): Promise<LandingSeed> {
  const seed = await createSeed(connectionString);
  return seed;
}

async function createSeed(connectionString: string): Promise<LandingSeed> {
  const pool = new pg.Pool({ connectionString });
  const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];
  const created = { perfumes: [] as string[], media: [] as string[], notes: [] as string[], faqs: [] as string[], brands: [] as string[], occasions: [] as string[], sizes: [] as string[] };

  const cleanup = async () => {
    const ids = created.perfumes;
    if (ids.length) {
      await q("DELETE FROM favorites WHERE perfume_id = ANY($1)", [ids]);
      for (const table of ["perfume_images", "perfume_size_prices", "perfume_scent_notes", "perfume_occasions"]) await q(`DELETE FROM ${table} WHERE perfume_id = ANY($1)`, [ids]);
      // A perfume and its slug row reference each other (RESTRICT). Disabling the foreign-key triggers needs a
      // superuser, so back to a slugless draft first (a published perfume must keep its slug), then both can go.
      await q("UPDATE perfumes SET status = 'draft', published_at = NULL, slug = NULL WHERE id = ANY($1)", [ids]);
      await q("DELETE FROM perfume_slugs WHERE perfume_id = ANY($1)", [ids]);
      await q("DELETE FROM perfumes WHERE id = ANY($1)", [ids]);
    }
    if (created.media.length) await q("DELETE FROM media_objects WHERE id = ANY($1)", [created.media]);
    if (created.faqs.length) await q("DELETE FROM faqs WHERE id = ANY($1)", [created.faqs]);
    if (created.notes.length) await q("DELETE FROM scent_notes WHERE id = ANY($1)", [created.notes]);
    if (created.occasions.length) await q("DELETE FROM occasions WHERE id = ANY($1)", [created.occasions]);
    if (created.brands.length) await q("DELETE FROM brands WHERE id = ANY($1)", [created.brands]);
    if (created.sizes.length) await q("DELETE FROM bottle_sizes WHERE id = ANY($1)", [created.sizes]);
    await pool.end();
  };

  try {
    return await build();
  } catch (error) {
    await cleanup();
    throw error;
  }

  async function build(): Promise<LandingSeed> {
  const sizeId = (await q("INSERT INTO bottle_sizes (size_ml, enabled) VALUES (7777, true) RETURNING id"))[0]!.id as string;
  created.sizes.push(sizeId);
  const brandId = (
    await q("INSERT INTO brands (name_en, name_fa, search_text) VALUES ('Maison E2E','میزون ای‌تو‌ای',$1) RETURNING id", [normalizeSearchText("Maison E2E میزون")])
  )[0]!.id as string;
  created.brands.push(brandId);
  const noteIds: string[] = [];
  for (const [en, fa] of [["Lemon", "لیمو"], ["Mint", "نعنا"], ["Rose", "رز"]] as const) {
    const id = (await q("INSERT INTO scent_notes (name_en, name_fa, search_text) VALUES ($1,$2,$3) RETURNING id", [en, fa, normalizeSearchText(`${en} ${fa}`)]))[0]!.id as string;
    noteIds.push(id);
  }
  created.notes.push(...noteIds);
  const occasionId = (await q("INSERT INTO occasions (name_en, name_fa, search_text) VALUES ('Wedding','عروسی',$1) RETURNING id", [normalizeSearchText("Wedding عروسی")]))[0]!.id as string;
  created.occasions.push(occasionId);

  const perfumes: SeededPerfume[] = [];
  for (const [index, [nameEn, nameFa, gender, temperature, unavailable]] of PERFUMES.entries()) {
    const slug = `${PREFIX}-${index + 1}`;
    const id = (
      await q(
        "INSERT INTO perfumes (brand_id, name_fa, name_en, description_fa, description_en, gender, temperature, availability, search_text) VALUES ($1,$2,$3,'d','d',$4,$5,$6,$7) RETURNING id",
        [brandId, nameFa, nameEn, gender, temperature, unavailable ? "unavailable" : "available", normalizeSearchText(`${nameFa} ${nameEn}`)],
      )
    )[0]!.id as string;
    created.perfumes.push(id);
    await q("INSERT INTO perfume_slugs (perfume_id, slug) VALUES ($1,$2)", [id, slug]);
    // Newest first by index: later perfumes are published more recently.
    await q("UPDATE perfumes SET slug = $2, status = 'published', published_at = now() - ($3 || ' minutes')::interval WHERE id = $1", [id, slug, String(100 - index)]);
    await q("INSERT INTO perfume_scent_notes (perfume_id, scent_note_id) VALUES ($1,$2)", [id, noteIds[index % noteIds.length]]);
    await q("INSERT INTO perfume_occasions (perfume_id, occasion_id) VALUES ($1,$2)", [id, occasionId]);
    const mediaId = (
      await q("INSERT INTO media_objects (bucket, object_key, mime_type, byte_size, width, height) VALUES ('public',$1,'image/webp',500,600,800) RETURNING id", [`${PREFIX}/p${index + 1}.webp`])
    )[0]!.id as string;
    created.media.push(mediaId);
    await q("INSERT INTO perfume_images (perfume_id, media_object_id, alt_fa, alt_en, position, is_primary) VALUES ($1,$2,$3,$4,0,true)", [id, mediaId, `تصویر ${nameFa}`, `${nameEn} bottle`]);
    await q("INSERT INTO perfume_size_prices (perfume_id, bottle_size_id, price_toman) VALUES ($1,$2,$3)", [id, sizeId, 150_000 + index * 10_000]);
    perfumes.push({ id, slug, nameEn, nameFa });
  }

  const faqIds: string[] = [];
  const faqs: [string, string, string, string][] = [
    ["What is this shop?", "این فروشگاه چیست؟", "A house for perfume, poured in every size we offer.", "خانه‌ای برای عطر در هر اندازه‌ای که عرضه می‌کنیم."],
    ["How do I order?", "چطور سفارش بدهم؟", "Pick a perfume.\nThen <b>checkout</b> in one step.", "یک عطر انتخاب کنید.\nسپس <b>پرداخت</b> کنید."],
  ];
  for (const [position, [qEn, qFa, aEn, aFa]] of faqs.entries()) {
    faqIds.push((await q("INSERT INTO faqs (position, question_fa, question_en, answer_fa, answer_en) VALUES ($1,$2,$3,$4,$5) RETURNING id", [position + 1, qFa, qEn, aFa, aEn]))[0]!.id as string);
  }
  created.faqs.push(...faqIds);

  return {
    perfumes,
    noteIds,
    faqIds,
    query: q,
    cleanup,
  };  }
}
