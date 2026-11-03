// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as schema from "../../server/database/schema";
import { perfumeReviewsPageSchema } from "../../shared/schemas/perfume-reviews";
import { getPerfumeDetail } from "../../server/services/catalog-detail.service";
import { getPerfumeReviews } from "../../server/services/catalog-reviews.service";
import { createReviewFactory } from "../fixtures/review-factory";

// Real-PostgreSQL contract for the public reviews read, built from the review factory only.
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const suite = adminUrl ? describe : describe.skip;
const DB_NAME = `perfume_reviews_test_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
let admin: pg.Client;
let pool: pg.Pool;
let db: ReturnType<typeof drizzle<typeof schema>>;

const urlFor = (database: string) => {
  const url = new URL(adminUrl!);
  url.pathname = `/${database}`;
  return url.toString();
};
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows;
const factory = createReviewFactory(q);

let counter = 0;
async function perfume(status: "published" | "draft" = "published", slug?: string) {
  counter += 1;
  const s = slug ?? `perfume-${counter}`;
  const brandId = (await q("INSERT INTO brands (name_en) VALUES ($1) RETURNING id", [`Brand ${counter}`]))[0].id as string;
  const id = (
    await q("INSERT INTO perfumes (brand_id, name_fa, name_en, description_fa, description_en, gender, temperature) VALUES ($1,'ع','P','d','d','both','warm') RETURNING id", [brandId])
  )[0].id as string;
  await q("INSERT INTO perfume_slugs (perfume_id, slug) VALUES ($1,$2)", [id, s]);
  await q("UPDATE perfumes SET slug = $2, status = $3, published_at = $4 WHERE id = $1", [id, s, status, status === "published" ? new Date() : null]);
  return { id, slug: s };
}
const reviews = (slug: string, cursor?: string | null) => getPerfumeReviews({ db, slug, cursor });
const minutes = (n: number) => new Date(Date.UTC(2026, 0, 1, 12, n));

suite("public perfume reviews", () => {
  let sizeId: string;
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
    await pool.query("ALTER TABLE orders DISABLE TRIGGER ALL");
    await pool.query("ALTER TABLE perfumes DISABLE TRIGGER ALL");
    for (const table of ["order_items", "orders", "reviews", "perfumes"]) await pool.query(`DELETE FROM ${table}`);
    await pool.query("ALTER TABLE orders ENABLE TRIGGER ALL");
    await pool.query("ALTER TABLE perfumes ENABLE TRIGGER ALL");
    for (const table of ["perfume_slugs", "users", "brands", "bottle_sizes", "media_objects"]) await pool.query(`DELETE FROM ${table}`);
    sizeId = (await q("INSERT INTO bottle_sizes (size_ml, enabled) VALUES (10, true) RETURNING id"))[0].id as string;
  });

  it("lists 10 of 12 verified reviews newest-verified first, then the last 2 without duplicates, matching the detail average", async () => {
    const p = await perfume();
    const ids: string[] = [];
    for (let i = 0; i < 12; i += 1) ids.push((await factory.review({ perfumeId: p.id, ranking: (i % 5) + 1, verifiedAt: minutes(i), createdAt: minutes(0) })).id);
    const first = await reviews(p.slug);
    expect(perfumeReviewsPageSchema.safeParse(first).success).toBe(true);
    expect(first.items.map((r) => r.id)).toEqual(ids.slice(2).reverse());
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = await reviews(p.slug, first.nextCursor);
    expect(second.items.map((r) => r.id)).toEqual([ids[1], ids[0]]);
    expect(second.nextCursor).toBeNull();
    // 12 rankings 1..5 cycling: (3 x 5 + 3 x 4 + 2 x 3 + 2 x 2 + 2 x 1)... the average covers all 12, not the 10 loaded.
    const rankings = Array.from({ length: 12 }, (_, i) => (i % 5) + 1);
    const detail = await getPerfumeDetail({ db, mediaBaseUrl: "https://media.test", slug: p.slug });
    expect(detail.rating.count).toBe(12);
    expect(detail.rating.average).toBeCloseTo(rankings.reduce((a, b) => a + b, 0) / 12, 10);
  });

  it("returns exactly 10 and no cursor for 10 reviews, and an empty page for none", async () => {
    const p = await perfume();
    expect(await reviews(p.slug)).toEqual({ items: [], nextCursor: null });
    for (let i = 0; i < 10; i += 1) await factory.review({ perfumeId: p.id, verifiedAt: minutes(i) });
    const page = await reviews(p.slug);
    expect(page.items).toHaveLength(10);
    expect(page.nextCursor).toBeNull();
  });

  it("breaks a verified_at tie by created_at descending, then by id", async () => {
    const p = await perfume();
    const same = minutes(5);
    const older = await factory.review({ perfumeId: p.id, verifiedAt: same, createdAt: minutes(1) });
    const newer = await factory.review({ perfumeId: p.id, verifiedAt: same, createdAt: minutes(2) });
    const tieA = await factory.review({ perfumeId: p.id, verifiedAt: same, createdAt: minutes(3) });
    const tieB = await factory.review({ perfumeId: p.id, verifiedAt: same, createdAt: minutes(3) });
    const [firstOfTie, secondOfTie] = [tieA.id, tieB.id].sort();
    expect((await reviews(p.slug)).items.map((r) => r.id)).toEqual([firstOfTie, secondOfTie, newer.id, older.id]);
  });

  it("pages through a tie spanning the page boundary without skipping or repeating", async () => {
    const p = await perfume();
    const all: string[] = [];
    for (let i = 0; i < 25; i += 1) all.push((await factory.review({ perfumeId: p.id, verifiedAt: minutes(i % 3), createdAt: minutes(i % 2) })).id);
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await reviews(p.slug, cursor);
      seen.push(...page.items.map((r) => r.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(25);
    expect(new Set(seen).size).toBe(25);
    expect([...seen].sort()).toEqual([...all].sort());
  });

  it("excludes pending, rejected and hidden reviews and other perfumes' reviews", async () => {
    const p = await perfume();
    const other = await perfume();
    const verified = await factory.review({ perfumeId: p.id, body: "shown" });
    await factory.review({ perfumeId: p.id, status: "pending" });
    await factory.review({ perfumeId: p.id, status: "rejected" });
    await factory.review({ perfumeId: p.id, status: "hidden" });
    await factory.review({ perfumeId: other.id, body: "elsewhere" });
    const page = await reviews(p.slug);
    expect(page.items.map((r) => r.id)).toEqual([verified.id]);
  });

  it("returns only the public fields, with the body's line breaks kept", async () => {
    const p = await perfume();
    const r = await factory.review({ perfumeId: p.id, ranking: 4, body: "Line one\nLine two", author: { givenName: "Sara" } });
    const page = await reviews(p.slug);
    expect(page.items).toEqual([{ id: r.id, ranking: 4, body: "Line one\nLine two", buyer: false, authorInitial: "S" }]);
    expect(Object.keys(page.items[0]!).sort()).toEqual(["authorInitial", "body", "buyer", "id", "ranking"]);
  });

  describe("author initial", () => {
    it("uses the first character of the given name, a Persian one included", async () => {
      const p = await perfume();
      await factory.review({ perfumeId: p.id, author: { givenName: "علی", familyName: "رضایی" }, verifiedAt: minutes(2) });
      await factory.review({ perfumeId: p.id, author: { givenName: "  mina " }, verifiedAt: minutes(1) });
      expect((await reviews(p.slug)).items.map((r) => r.authorInitial)).toEqual(["ع", "m"]);
    });
    it("falls back to the family name, then to null (never the phone number)", async () => {
      const p = await perfume();
      await factory.review({ perfumeId: p.id, author: { familyName: "Karimi" }, verifiedAt: minutes(2) });
      await factory.review({ perfumeId: p.id, author: {}, verifiedAt: minutes(1) });
      await factory.review({ perfumeId: p.id, author: { givenName: "   " }, verifiedAt: minutes(0) });
      const page = await reviews(p.slug);
      expect(page.items.map((r) => r.authorInitial)).toEqual(["K", null, null]);
      expect(JSON.stringify(page)).not.toContain("+98");
    });
  });

  describe("Buyer", () => {
    const buyer = async (order?: (userId: string, perfumeId: string) => Promise<unknown>) => {
      const p = await perfume();
      const r = await factory.review({ perfumeId: p.id });
      if (order) await order(r.userId, p.id);
      return (await reviews(p.slug)).items.find((item) => item.id === r.id)!.buyer;
    };
    it("is true for an order of the perfume with verified payment", async () => {
      expect(await buyer((userId, perfumeId) => factory.order({ userId, perfumeId, bottleSizeId: sizeId, state: "paid" }))).toBe(true);
      expect(await buyer((userId, perfumeId) => factory.order({ userId, perfumeId, bottleSizeId: sizeId, state: "delivered" }))).toBe(true);
    });
    it("is false without any order", async () => {
      expect(await buyer()).toBe(false);
    });
    it("is false when the order was never paid or its payment is pending", async () => {
      expect(await buyer((userId, perfumeId) => factory.order({ userId, perfumeId, bottleSizeId: sizeId, state: "pending_payment", paidAt: null }))).toBe(false);
      expect(await buyer((userId, perfumeId) => factory.order({ userId, perfumeId, bottleSizeId: sizeId, state: "cancelled", paidAt: null }))).toBe(false);
    });
    it("is false when the order was cancelled after payment, refunded or not yet", async () => {
      expect(await buyer((userId, perfumeId) => factory.order({ userId, perfumeId, bottleSizeId: sizeId, state: "cancelled", paidAt: new Date() }))).toBe(false);
    });
    it("is false when the order was fully refunded", async () => {
      expect(await buyer((userId, perfumeId) => factory.order({ userId, perfumeId, bottleSizeId: sizeId, state: "refunded" }))).toBe(false);
    });
    it("is true when one qualifying order exists next to a refunded one", async () => {
      expect(
        await buyer(async (userId, perfumeId) => {
          await factory.order({ userId, perfumeId, bottleSizeId: sizeId, state: "refunded" });
          await factory.order({ userId, perfumeId, bottleSizeId: sizeId, state: "paid" });
        }),
      ).toBe(true);
    });
    it("is false for a paid order of another perfume or by another user", async () => {
      const other = await perfume();
      expect(await buyer((userId) => factory.order({ userId, perfumeId: other.id, bottleSizeId: sizeId }))).toBe(false);
      const stranger = await factory.user();
      expect(await buyer((_userId, perfumeId) => factory.order({ userId: stranger, perfumeId, bottleSizeId: sizeId }))).toBe(false);
    });
  });

  it("keeps reviews visible for an unavailable perfume", async () => {
    const p = await perfume();
    await q("UPDATE perfumes SET availability = 'unavailable' WHERE id = $1", [p.id]);
    await factory.review({ perfumeId: p.id });
    expect((await reviews(p.slug)).items).toHaveLength(1);
  });

  describe("which perfumes answer", () => {
    it("answers a historical slug with the reviews", async () => {
      const p = await perfume("published", "old-slug");
      await q("UPDATE perfume_slugs SET is_current = false WHERE perfume_id = $1", [p.id]);
      await q("INSERT INTO perfume_slugs (perfume_id, slug) VALUES ($1,'new-slug')", [p.id]);
      await q("ALTER TABLE perfumes DISABLE TRIGGER ALL");
      await q("UPDATE perfumes SET slug = 'new-slug' WHERE id = $1", [p.id]);
      await q("ALTER TABLE perfumes ENABLE TRIGGER ALL");
      await factory.review({ perfumeId: p.id });
      expect((await reviews("old-slug")).items).toHaveLength(1);
      expect((await reviews("new-slug")).items).toHaveLength(1);
    });
    it("answers 404 for a draft, an unknown or a malformed slug", async () => {
      const draft = await perfume("draft", "draft-one");
      await factory.review({ perfumeId: draft.id });
      const notFound = { statusCode: 404, data: { code: "not_found" } };
      await expect(reviews("draft-one")).rejects.toMatchObject(notFound);
      await expect(reviews("nobody")).rejects.toMatchObject(notFound);
      await expect(reviews("Not A Slug!")).rejects.toMatchObject(notFound);
    });
  });

  describe("cursor", () => {
    it("answers 400 invalid_cursor for a malformed or foreign cursor", async () => {
      const p = await perfume();
      await factory.review({ perfumeId: p.id });
      const invalid = { statusCode: 400, data: { code: "invalid_cursor" } };
      for (const bad of ["!!!", "a".repeat(2000), Buffer.from("{}").toString("base64url"), Buffer.from(JSON.stringify({ v: 1, a: "x", c: "y", i: "z" })).toString("base64url")]) {
        await expect(reviews(p.slug, bad)).rejects.toMatchObject(invalid);
      }
    });
  });
});
