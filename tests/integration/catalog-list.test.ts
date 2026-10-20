// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as schema from "../../server/database/schema";
import { rebuildPerfumeSearchText } from "../../server/repositories/perfume-search.repository";
import { catalogListPageSchema } from "../../shared/schemas/catalog-list";
import { listPerfumes } from "../../server/services/catalog-list.service";

// Real-PostgreSQL contract for the public catalog list, built from fixtures only (no seeded catalog).
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const suite = adminUrl ? describe : describe.skip;
const DB_NAME = `perfume_catalog_list_test_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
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
    await q(
      "INSERT INTO media_objects (bucket, object_key, mime_type, byte_size, width, height) VALUES ('public',$1,'image/webp',1000,$2,$3) RETURNING id",
      [key, w, h],
    )
  )[0].id as string;
}
async function brand(nameEn: string, nameFa: string | null = null) {
  return (await q("INSERT INTO brands (name_en, name_fa) VALUES ($1,$2) RETURNING id", [nameEn, nameFa]))[0].id as string;
}
async function note(nameEn: string, nameFa: string) {
  return (await q("INSERT INTO scent_notes (name_fa, name_en) VALUES ($1,$2) RETURNING id", [nameFa, nameEn]))[0].id as string;
}
async function occasion(nameEn: string, nameFa: string) {
  return (await q("INSERT INTO occasions (name_fa, name_en) VALUES ($1,$2) RETURNING id", [nameFa, nameEn]))[0].id as string;
}
async function size(ml: number, enabled: boolean) {
  return (await q("INSERT INTO bottle_sizes (size_ml, enabled) VALUES ($1,$2) RETURNING id", [ml, enabled]))[0].id as string;
}

let counter = 0;
interface PerfumeOptions {
  brandId: string;
  slug?: string;
  nameEn?: string;
  nameFa?: string;
  status?: "draft" | "published" | "archived";
  availability?: "available" | "unavailable";
  gender?: "women" | "men" | "both";
  temperature?: "cold" | "warm";
  notes?: string[];
  occasions?: string[];
  prices?: Array<[string, number]>;
  image?: boolean;
  publishedAt?: Date;
}
async function perfume(o: PerfumeOptions) {
  counter += 1;
  const slug = o.slug ?? `perfume-${String(counter).padStart(3, "0")}`;
  const status = o.status ?? "published";
  const id = (
    await q(
      "INSERT INTO perfumes (brand_id, name_fa, name_en, description_fa, description_en, gender, temperature, availability) VALUES ($1,$2,$3,'d','d',$4,$5,$6) RETURNING id",
      [o.brandId, o.nameFa ?? `عطر ${counter}`, o.nameEn ?? `Perfume ${counter}`, o.gender ?? "both", o.temperature ?? "warm", o.availability ?? "available"],
    )
  )[0].id as string;
  await q("INSERT INTO perfume_slugs (perfume_id, slug) VALUES ($1,$2)", [id, slug]);
  await q("UPDATE perfumes SET slug = $2, status = $3, published_at = $4 WHERE id = $1", [
    id,
    slug,
    status,
    status === "published" ? (o.publishedAt ?? new Date(Date.now() - (1000 - counter) * 60_000)) : null,
  ]);
  for (const noteId of o.notes ?? []) await q("INSERT INTO perfume_scent_notes (perfume_id, scent_note_id) VALUES ($1,$2)", [id, noteId]);
  for (const occasionId of o.occasions ?? []) await q("INSERT INTO perfume_occasions (perfume_id, occasion_id) VALUES ($1,$2)", [id, occasionId]);
  if (o.image !== false) {
    const mediaId = await media(`perfumes/${slug}.webp`);
    await q("INSERT INTO perfume_images (perfume_id, media_object_id, alt_fa, alt_en, position, is_primary) VALUES ($1,$2,'alt-fa','alt-en',0,true)", [id, mediaId]);
  }
  for (const [sizeId, price] of o.prices ?? []) {
    await q("INSERT INTO perfume_size_prices (perfume_id, bottle_size_id, price_toman) VALUES ($1,$2,$3)", [id, sizeId, price]);
  }
  await rebuildPerfumeSearchText(db, [id]);
  return { id, slug };
}

type Query = Record<string, unknown>;
const list = (query: Query = {}, cursor?: string | null) => listPerfumes({ db, mediaBaseUrl: BASE, query, cursor });
const slugs = (page: { items: { slug: string }[] }) => page.items.map((item) => item.slug);

suite("public catalog list", () => {
  let s10: string;
  let s30: string;
  let off: string;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE "${DB_NAME}"`);
    pool = new pg.Pool({ connectionString: urlFor(DB_NAME) });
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
    s10 = await size(10, true);
    s30 = await size(30, true);
    off = await size(100, false);
  });

  it("returns an empty page for an empty catalog", async () => {
    expect(await list()).toEqual({ items: [], nextCursor: null });
  });

  it("lists published, complete perfumes newest first with the card payload", async () => {
    const chanel = await brand("Chanel", "شانل");
    const plain = await brand("Plain");
    const rose = await note("Rose", "گل رز");
    const first = await perfume({ brandId: chanel, slug: "older", nameEn: "Older", nameFa: "قدیمی", notes: [rose], prices: [[s10, 180_000], [s30, 280_000], [off, 50_000]], publishedAt: new Date("2026-01-01T00:00:00Z") });
    const second = await perfume({ brandId: plain, slug: "newer", nameEn: "Newer", nameFa: "جدید", availability: "unavailable", prices: [[s30, 400_000]], publishedAt: new Date("2026-02-01T00:00:00Z") });
    const page = await list();
    expect(catalogListPageSchema.safeParse(page).success).toBe(true);
    expect(slugs(page)).toEqual(["newer", "older"]);
    expect(page.nextCursor).toBeNull();
    expect(page.items[1]).toEqual({
      id: first.id,
      slug: "older",
      name: { fa: "قدیمی", en: "Older" },
      image: { url: `${BASE}/perfumes/older.webp`, alt: { fa: "alt-fa", en: "alt-en" }, width: 600, height: 800 },
      fromPriceToman: 180_000,
      unavailable: false,
      brand: { fa: "شانل", en: "Chanel" },
      notes: { fa: ["گل رز"], en: ["Rose"] },
      sizeMl: null,
    });
    expect(page.items[0]).toMatchObject({ id: second.id, unavailable: true, fromPriceToman: 400_000, brand: { fa: "Plain", en: "Plain" }, notes: { fa: [], en: [] } });
  });

  it("never lists drafts, archived or incomplete perfumes", async () => {
    const b = await brand("B");
    await perfume({ brandId: b, slug: "live", prices: [[s10, 1000]] });
    await perfume({ brandId: b, slug: "draft", status: "draft", prices: [[s10, 1000]] });
    await perfume({ brandId: b, slug: "archived", status: "archived", prices: [[s10, 1000]] });
    await perfume({ brandId: b, slug: "no-image", image: false, prices: [[s10, 1000]] });
    await perfume({ brandId: b, slug: "no-enabled-price", prices: [[off, 1000]] });
    await perfume({ brandId: b, slug: "no-price" });
    expect(slugs(await list())).toEqual(["live"]);
  });

  it("returns exactly 24 per batch with a cursor, and the rest on the next batch", async () => {
    const b = await brand("B");
    for (let i = 0; i < 30; i += 1) await perfume({ brandId: b, prices: [[s10, 1000 + i]] });
    const first = await list();
    expect(first.items).toHaveLength(24);
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = await list({}, first.nextCursor);
    expect(second.items).toHaveLength(6);
    expect(second.nextCursor).toBeNull();
    expect(new Set([...slugs(first), ...slugs(second)]).size).toBe(30);
  });

  describe("filters", () => {
    it("matches brand, note and occasion with OR inside a group and AND across groups", async () => {
      const b1 = await brand("B1");
      const b2 = await brand("B2");
      const rose = await note("Rose", "گل رز");
      const oud = await note("Oud", "عود");
      const evening = await occasion("Evening", "شب");
      const daily = await occasion("Daily", "روزانه");
      await perfume({ brandId: b1, slug: "a", notes: [rose], occasions: [evening], prices: [[s10, 1000]] });
      await perfume({ brandId: b1, slug: "b", notes: [oud], occasions: [daily], prices: [[s10, 1000]] });
      await perfume({ brandId: b2, slug: "c", notes: [rose, oud], occasions: [evening], prices: [[s10, 1000]] });
      await perfume({ brandId: b2, slug: "d", prices: [[s10, 1000]] });
      const sorted = async (query: Query) => slugs(await list(query)).sort();
      expect(await sorted({ brand: b1 })).toEqual(["a", "b"]);
      expect(await sorted({ brand: [b1, b2] })).toEqual(["a", "b", "c", "d"]);
      expect(await sorted({ note: rose })).toEqual(["a", "c"]);
      expect(await sorted({ note: [rose, oud] })).toEqual(["a", "b", "c"]);
      expect(await sorted({ occasion: daily })).toEqual(["b"]);
      expect(await sorted({ occasion: [evening, daily] })).toEqual(["a", "b", "c"]);
      expect(await sorted({ brand: b2, note: rose })).toEqual(["c"]);
      expect(await sorted({ brand: b1, note: [rose, oud], occasion: evening })).toEqual(["a"]);
      expect(await sorted({ brand: b1, note: rose, occasion: daily })).toEqual([]);
    });

    it("gives gender the catalog semantics: women = women+both, men = men+both, unisex = both", async () => {
      const b = await brand("B");
      await perfume({ brandId: b, slug: "w", gender: "women", prices: [[s10, 1000]] });
      await perfume({ brandId: b, slug: "m", gender: "men", prices: [[s10, 1000]] });
      await perfume({ brandId: b, slug: "u", gender: "both", prices: [[s10, 1000]] });
      const sorted = async (query: Query) => slugs(await list(query)).sort();
      expect(await sorted({ gender: "women" })).toEqual(["u", "w"]);
      expect(await sorted({ gender: "men" })).toEqual(["m", "u"]);
      expect(await sorted({ gender: "unisex" })).toEqual(["u"]);
      expect(await sorted({ gender: ["women", "men"] })).toEqual(["m", "u", "w"]);
    });

    it("filters by temperature and by purchase availability", async () => {
      const b = await brand("B");
      await perfume({ brandId: b, slug: "cold-yes", temperature: "cold", prices: [[s10, 1000]] });
      await perfume({ brandId: b, slug: "warm-no", temperature: "warm", availability: "unavailable", prices: [[s10, 1000]] });
      expect(slugs(await list({ temperature: "cold" }))).toEqual(["cold-yes"]);
      expect(slugs(await list({ temperature: ["cold", "warm"] })).sort()).toEqual(["cold-yes", "warm-no"]);
      expect(slugs(await list({ available: "1" }))).toEqual(["cold-yes"]);
      expect(slugs(await list({})).sort()).toEqual(["cold-yes", "warm-no"]);
    });

    it("applies an inclusive price range on the lowest enabled-size price", async () => {
      const b = await brand("B");
      await perfume({ brandId: b, slug: "p100", prices: [[s10, 100_000], [s30, 900_000]] });
      await perfume({ brandId: b, slug: "p200", prices: [[s10, 200_000]] });
      await perfume({ brandId: b, slug: "p300", prices: [[s10, 300_000], [off, 10_000]] }); // the disabled size is ignored
      const sorted = async (query: Query) => slugs(await list(query)).sort();
      expect(await sorted({ priceMin: "100000", priceMax: "300000" })).toEqual(["p100", "p200", "p300"]);
      expect(await sorted({ priceMin: "100001", priceMax: "299999" })).toEqual(["p200"]);
      expect(await sorted({ priceMin: "200000" })).toEqual(["p200", "p300"]);
      expect(await sorted({ priceMax: "100000" })).toEqual(["p100"]);
      expect(await sorted({ priceMin: "500", priceMax: "100" })).toEqual(["p100", "p200", "p300"]); // contradictory bounds are ignored
    });

    it("uses the selected size's price for the range and for the card, and ignores a size that is not enabled", async () => {
      const b = await brand("B");
      await perfume({ brandId: b, slug: "x", prices: [[s10, 100_000], [s30, 500_000]] });
      await perfume({ brandId: b, slug: "y", prices: [[s10, 150_000], [s30, 250_000]] });
      const bySize = await list({ size: "30", priceMax: "300000" });
      expect(slugs(bySize)).toEqual(["y"]);
      expect(bySize.items[0]).toMatchObject({ fromPriceToman: 250_000, sizeMl: 30 });
      const lowest = await list({ priceMax: "120000" });
      expect(slugs(lowest)).toEqual(["x"]);
      expect(lowest.items[0]).toMatchObject({ fromPriceToman: 100_000, sizeMl: null });
      const notEnabled = await list({ size: "100" });
      expect(notEnabled.items.every((item) => item.sizeMl === null)).toBe(true);
      expect(notEnabled.items).toHaveLength(2);
    });

    it("never returns a draft or archived perfume whatever the filters", async () => {
      const b = await brand("B");
      await perfume({ brandId: b, slug: "draft", status: "draft", prices: [[s10, 1000]] });
      await perfume({ brandId: b, slug: "archived", status: "archived", prices: [[s10, 1000]] });
      expect(slugs(await list({ brand: b, gender: "unisex", temperature: "warm", available: "1" }))).toEqual([]);
    });
  });

  describe("card notes", () => {
    it("shows at most two notes per locale, ordered by published-perfume count, then name", async () => {
      const b = await brand("B");
      const popular = await note("Aaa", "ب");
      const mid = await note("Mmm", "الف");
      const tieZ = await note("Zzz", "پ");
      const rare = await note("Rrr", "ت");
      await perfume({ brandId: b, slug: "target", notes: [popular, mid, tieZ, rare], prices: [[s10, 1000]] });
      await perfume({ brandId: b, slug: "o1", notes: [popular, mid], prices: [[s10, 1000]] });
      await perfume({ brandId: b, slug: "o2", notes: [popular, mid], prices: [[s10, 1000]] });
      await perfume({ brandId: b, slug: "o3", notes: [popular], prices: [[s10, 1000]], status: "draft" }); // a draft does not count
      const card = (await list()).items.find((item) => item.slug === "target")!;
      // Popular and Mmm tie on count (3 published perfumes each); each locale breaks the tie by its own names.
      expect(card.notes.en).toEqual(["Aaa", "Mmm"]);
      expect(card.notes.fa).toEqual(["الف", "ب"]);
    });
  });

  describe("search", () => {
    it("matches names after normalizing Yeh and Kaf variants, case and whitespace", async () => {
      const b = await brand("Maison");
      await perfume({ brandId: b, slug: "yas", nameFa: "گل یاس", nameEn: "Jasmine Bloom", prices: [[s10, 1000]] });
      await perfume({ brandId: b, slug: "ketab", nameFa: "کتاب عطر", nameEn: "Book of Scent", prices: [[s10, 1000]] });
      await perfume({ brandId: b, slug: "other", nameFa: "چیز دیگر", nameEn: "Something Else", prices: [[s10, 1000]] });
      expect(slugs(await list({ q: "ياس" }))).toEqual(["yas"]); // Arabic Yeh
      expect(slugs(await list({ q: "كتاب" }))).toEqual(["ketab"]); // Arabic Kaf
      expect(slugs(await list({ q: "  JASMINE   bloom " }))).toEqual(["yas"]);
      expect(slugs(await list({ q: "zzz-nothing" }))).toEqual([]);
    });

    it("matches brand, note and occasion labels and returns their perfumes", async () => {
      const dior = await brand("Dior", "دیور");
      const other = await brand("Other");
      const vanilla = await note("Vanilla", "وانیل");
      const evening = await occasion("Evening Party", "مهمانی شب");
      await perfume({ brandId: dior, slug: "by-brand", prices: [[s10, 1000]] });
      await perfume({ brandId: other, slug: "by-note", notes: [vanilla], prices: [[s10, 1000]] });
      await perfume({ brandId: other, slug: "by-occasion", occasions: [evening], prices: [[s10, 1000]] });
      await perfume({ brandId: other, slug: "plain", prices: [[s10, 1000]] });
      expect(slugs(await list({ q: "dior" }))).toEqual(["by-brand"]);
      expect(slugs(await list({ q: "دیور" }))).toEqual(["by-brand"]);
      expect(slugs(await list({ q: "vanilla" }))).toEqual(["by-note"]);
      expect(slugs(await list({ q: "مهمانی" }))).toEqual(["by-occasion"]);
    });

    it("matches category names in both languages as prefixes without confusing men and women", async () => {
      const b = await brand("B");
      await perfume({ brandId: b, slug: "w", gender: "women", temperature: "warm", prices: [[s10, 1000]] });
      await perfume({ brandId: b, slug: "m", gender: "men", temperature: "cold", prices: [[s10, 1000]] });
      await perfume({ brandId: b, slug: "u", gender: "both", temperature: "cold", prices: [[s10, 1000]] });
      const sorted = async (q: string) => slugs(await list({ q })).sort();
      expect(await sorted("women")).toEqual(["u", "w"]);
      expect(await sorted("زنانه")).toEqual(["u", "w"]);
      expect(await sorted("men")).toEqual(["m", "u"]);
      expect(await sorted("cold")).toEqual(["m", "u"]);
      expect(await sorted("سرد")).toEqual(["m", "u"]);
      expect(await sorted("warm")).toEqual(["w"]);
    });

    it("has no minimum length, treats blank as no search, and matches LIKE characters literally", async () => {
      const b = await brand("B");
      await perfume({ brandId: b, slug: "one", nameEn: "Alpha", nameFa: "الف", prices: [[s10, 1000]] });
      await perfume({ brandId: b, slug: "two", nameEn: "Zed", nameFa: "زد", prices: [[s10, 1000]] });
      expect(slugs(await list({ q: "z" }))).toEqual(["two"]);
      expect(slugs(await list({ q: "   " })).sort()).toEqual(["one", "two"]);
      expect(slugs(await list({ q: "%" }))).toEqual([]);
      expect(slugs(await list({ q: "_" }))).toEqual([]);
    });

    it("combines search with filters and never reveals drafts or archived perfumes", async () => {
      const b = await brand("Maison");
      await perfume({ brandId: b, slug: "live", nameEn: "Oud Royal", gender: "men", prices: [[s10, 1000]] });
      await perfume({ brandId: b, slug: "live-women", nameEn: "Oud Rose", gender: "women", prices: [[s10, 1000]] });
      await perfume({ brandId: b, slug: "draft", nameEn: "Oud Draft", status: "draft", prices: [[s10, 1000]] });
      await perfume({ brandId: b, slug: "gone", nameEn: "Oud Gone", status: "archived", prices: [[s10, 1000]] });
      expect(slugs(await list({ q: "oud" })).sort()).toEqual(["live", "live-women"]);
      expect(slugs(await list({ q: "oud", gender: "men" }))).toEqual(["live"]);
      expect(slugs(await list({ q: "oud", gender: "unisex" }))).toEqual([]);
    });
  });

  describe("sorts and cursor", () => {
    interface Seeded { slug: string; publishedAt: number; lo: number; hi: number }
    // 55 perfumes with deliberate ties: publication time in groups of 5, lowest price in groups of 7.
    async function seed(count = 55): Promise<Seeded[]> {
      const b = await brand("B");
      const base = Date.parse("2026-03-01T00:00:00Z");
      const seeded: Seeded[] = [];
      for (let i = 0; i < count; i += 1) {
        const lo = 100_000 * (Math.floor(i / 7) + 1);
        const hi = lo + 50_000 + (i % 3) * 1000;
        const publishedAt = base + Math.floor(i / 5) * 3_600_000;
        const { slug } = await perfume({ brandId: b, slug: `item-${String(i).padStart(3, "0")}`, prices: [[s10, lo], [s30, hi]], publishedAt: new Date(publishedAt) });
        seeded.push({ slug, publishedAt, lo, hi });
      }
      return seeded;
    }
    const bySlug = (a: Seeded, b: Seeded) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
    const expected = {
      newest: (rows: Seeded[]) => [...rows].sort((a, b) => b.publishedAt - a.publishedAt || bySlug(a, b)),
      oldest: (rows: Seeded[]) => [...rows].sort((a, b) => a.publishedAt - b.publishedAt || bySlug(a, b)),
      cheapest: (rows: Seeded[]) => [...rows].sort((a, b) => a.lo - b.lo || bySlug(a, b)),
      expensive: (rows: Seeded[]) => [...rows].sort((a, b) => b.hi - a.hi || bySlug(a, b)),
    };

    async function allBatches(query: Query) {
      const batches: string[][] = [];
      let cursor: string | null = null;
      do {
        const page = await list(query, cursor);
        batches.push(slugs(page));
        cursor = page.nextCursor;
      } while (cursor);
      return batches;
    }

    for (const sort of ["newest", "oldest", "cheapest", "expensive"] as const) {
      it(`orders ${sort} with a slug tie-break and pages through 3 batches without duplicates or gaps`, async () => {
        const rows = await seed();
        const batches = await allBatches({ sort });
        expect(batches.map((batch) => batch.length)).toEqual([24, 24, 7]);
        expect(batches.flat()).toEqual(expected[sort](rows).map((row) => row.slug));
      });
    }

    it("treats a missing sort as newest and keeps the order stable across identical requests", async () => {
      await seed(10);
      const first = slugs(await list({}));
      expect(first).toEqual(slugs(await list({ sort: "newest" })));
      expect(first).toEqual(slugs(await list({})));
    });

    it("sorts by the selected size's price when a size is chosen", async () => {
      const b = await brand("B");
      await perfume({ brandId: b, slug: "a", prices: [[s10, 100], [s30, 900]] });
      await perfume({ brandId: b, slug: "b", prices: [[s10, 500], [s30, 200]] });
      expect(slugs(await list({ sort: "cheapest" }))).toEqual(["a", "b"]);
      expect(slugs(await list({ sort: "cheapest", size: "30" }))).toEqual(["b", "a"]);
      expect(slugs(await list({ sort: "expensive", size: "30" }))).toEqual(["a", "b"]);
    });

    it("pages the ranking sorts newest-first until their own queries exist", async () => {
      const rows = await seed(30);
      for (const sort of ["popular", "bestseller", "suggested"] as const) {
        const batches = await allBatches({ sort });
        expect(batches.flat()).toEqual(expected.newest(rows).map((row) => row.slug));
      }
    });

    it("rejects a malformed cursor and a cursor issued for another sort", async () => {
      await seed(30);
      const cheap = (await list({ sort: "cheapest" })).nextCursor!;
      await expect(list({ sort: "newest" }, cheap)).rejects.toMatchObject({ statusCode: 400, data: { code: "invalid_cursor" } });
      await expect(list({}, "not-a-cursor")).rejects.toMatchObject({ statusCode: 400, data: { code: "invalid_cursor" } });
    });

    it("keeps a cursor valid while filters change what follows, never repeating an item", async () => {
      const rows = await seed(40);
      const firstPage = await list({ gender: "unisex" });
      const continued = await list({ gender: "unisex" }, firstPage.nextCursor);
      expect(new Set([...slugs(firstPage), ...slugs(continued)]).size).toBe(slugs(firstPage).length + slugs(continued).length);
      expect(slugs(firstPage).length + slugs(continued).length).toBe(rows.length);
    });
  });
});
