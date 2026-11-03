// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as schema from "../../server/database/schema";
import { publishedSlugs } from "../../server/repositories/catalog-detail.repository";
import { resolvePerfumeRedirect } from "../../server/utils/perfume-redirect";

const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const suite = adminUrl ? describe : describe.skip;
const DB_NAME = `perfume_redirect_test_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
let admin: pg.Client;
let pool: pg.Pool;
let db: ReturnType<typeof drizzle<typeof schema>>;
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows;

async function perfume(slug: string, status: "draft" | "published" | "archived", history: string[] = []) {
  const brandId = (await q("INSERT INTO brands (name_en) VALUES ($1) RETURNING id", [`B ${slug}`]))[0].id as string;
  const id = (
    await q(
      "INSERT INTO perfumes (brand_id, name_fa, name_en, description_fa, description_en, gender, temperature) VALUES ($1,'ن','N','d','d','both','warm') RETURNING id",
      [brandId],
    )
  )[0].id as string;
  for (const old of history) await q("INSERT INTO perfume_slugs (perfume_id, slug, is_current) VALUES ($1,$2,false)", [id, old]);
  await q("INSERT INTO perfume_slugs (perfume_id, slug) VALUES ($1,$2)", [id, slug]);
  await q("UPDATE perfumes SET slug = $2, status = $3, published_at = $4 WHERE id = $1", [id, slug, status, status === "published" ? new Date() : null]);
}

suite("perfume page redirect and sitemap source", () => {
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE "${DB_NAME}"`);
    const url = new URL(adminUrl!);
    url.pathname = `/${DB_NAME}`;
    pool = new pg.Pool({ connectionString: url.toString() });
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
    await pool.query("DELETE FROM perfumes");
    await pool.query("ALTER TABLE perfumes ENABLE TRIGGER ALL");
    await pool.query("DELETE FROM perfume_slugs");
    await pool.query("DELETE FROM brands");
  });

  it("redirects a historical slug to the current one, keeping locale prefix and query", async () => {
    await perfume("royal-oud", "published", ["oud-royal"]);
    expect(await resolvePerfumeRedirect(db, "/perfume/oud-royal", "")).toBe("/perfume/royal-oud");
    expect(await resolvePerfumeRedirect(db, "/en/perfume/oud-royal", "?ref=menu")).toBe("/en/perfume/royal-oud?ref=menu");
  });

  it("does not redirect a current, unknown, draft, archived or non-perfume path", async () => {
    await perfume("live", "published");
    await perfume("old-draft-now", "draft", ["was-draft"]);
    await perfume("shelved", "archived", ["was-shelved"]);
    for (const path of ["/perfume/live", "/perfume/nope", "/perfume/was-draft", "/perfume/was-shelved", "/shop", "/perfume/a/b"]) {
      expect(await resolvePerfumeRedirect(db, path, ""), path).toBeNull();
    }
  });

  it("lists only current slugs of published perfumes in the sitemap source", async () => {
    await perfume("b-two", "published", ["b-old"]);
    await perfume("a-one", "published");
    await perfume("hidden", "draft");
    await perfume("gone", "archived");
    expect((await publishedSlugs(db)).map((row) => row.slug)).toEqual(["a-one", "b-two"]);
  });
});
