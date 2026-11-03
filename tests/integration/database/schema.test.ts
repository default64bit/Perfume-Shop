// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { POLICY_PAGE_KEYS } from "../../../shared/constants/database-enums";

// Real-PostgreSQL contract tests for the schema and migrations. They need a PostgreSQL 18 server
// reachable with a superuser/CREATEDB connection string in TEST_DATABASE_ADMIN_URL; without it the
// suite is skipped (it never touches DATABASE_URL). Each run creates and drops its own database,
// owned by a non-superuser role like the production application role.
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const suite = adminUrl ? describe : describe.skip;

const DB_NAME = `perfume_schema_test_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
const APP_ROLE = `perfume_schema_test_app_${DB_NAME.slice(-12)}`;
let admin: pg.Client;
let pool: pg.Pool;

function urlFor(database: string, user?: string, password?: string) {
  const url = new URL(adminUrl!);
  url.pathname = `/${database}`;
  if (user) {
    url.username = user;
    url.password = password ?? "";
  }
  return url.toString();
}

const q = (sql: string, params: unknown[] = []) => pool.query(sql, params);

// Resolves to the violated constraint name (or the trigger message) so tests assert the real reason.
async function violation(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const e = error as { constraint?: string; message: string; code?: string };
    return e.constraint ?? e.message;
  }
  return "NO_ERROR";
}

async function one<T = Record<string, never>>(sql: string, params: unknown[] = []): Promise<T> {
  const result = await q(sql, params);
  return result.rows[0] as T;
}

let phoneCounter = 0;
async function newUser(overrides: { status?: string; isDefaultAdmin?: boolean } = {}) {
  phoneCounter += 1;
  const phone = `+98912${String(phoneCounter).padStart(7, "0")}`;
  const row = await one<{ id: string }>(
    `insert into users (phone_e164, status, is_default_admin) values ($1, $2, $3) returning id`,
    [phone, overrides.status ?? "active", overrides.isDefaultAdmin ?? false],
  );
  return row.id;
}

async function newMedia(key = `img/${randomUUID()}.webp`) {
  const row = await one<{ id: string }>(
    `insert into media_objects (bucket, object_key, mime_type, byte_size, width, height)
     values ('public', $1, 'image/webp', 1000, 100, 100) returning id`,
    [key],
  );
  return row.id;
}

async function newBrand() {
  const row = await one<{ id: string }>(`insert into brands (name_en) values ('Brand ' || gen_random_uuid()) returning id`);
  return row.id;
}

async function newPerfume(slug: string | null = null, brandId?: string) {
  const row = await one<{ id: string }>(
    `insert into perfumes (brand_id) values ($1) returning id`,
    [brandId ?? null],
  );
  if (slug) {
    await q(`insert into perfume_slugs (perfume_id, slug) values ($1, $2)`, [row.id, slug]);
    await q(`update perfumes set slug = $2 where id = $1`, [row.id, slug]);
  }
  return row.id;
}

async function newSize(ml: number) {
  const row = await one<{ id: string }>(`insert into bottle_sizes (size_ml, enabled) values ($1, true) returning id`, [ml]);
  return row.id;
}

async function newWallet(userId: string) {
  return (await one<{ id: string }>(`insert into wallet_accounts (user_id) values ($1) returning id`, [userId])).id;
}

async function newOrder(userId: string, overrides: Record<string, unknown> = {}) {
  const o = {
    state: "pending_payment",
    merchandise: 1_000_000,
    discount: 0,
    delivery: 50_000,
    giftWrap: 0,
    payable: 1_050_000,
    paidAt: null as Date | null,
    ...overrides,
  };
  const row = await one<{ id: string; order_number: string }>(
    `insert into orders (user_id, state, checkout_locale, purchaser_given_name, purchaser_family_name,
       purchaser_phone_snapshot, delivery_province, delivery_city, delivery_postal_code, delivery_address_text, recipient_phone,
       merchandise_subtotal_toman, list_subtotal_toman, discount_toman, delivery_base_fee_toman, free_delivery_threshold_toman,
       qualifying_subtotal_toman, free_delivery_applied, delivery_charge_toman, gift_wrap_selected,
       gift_wrap_fee_toman, payable_total_toman, paid_at)
     values ($1, $2, 'fa', 'A', 'B', '+989120000000', 'tehran', 'Tehran', '1234567890', 'street', '+989120000001',
       $3, $3, $4, 50000, 5000000, $3, false, $5, $6, $7, $8, $9)
     returning id, order_number`,
    [userId, o.state, o.merchandise, o.discount, o.delivery, o.giftWrap > 0, o.giftWrap, o.payable, o.paidAt],
  );
  return row;
}

suite("database schema (real PostgreSQL)", () => {
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`create role ${APP_ROLE} login password 'apppw'`);
    await admin.query(`create database ${DB_NAME} owner ${APP_ROLE}`);
    pool = new pg.Pool({ connectionString: urlFor(DB_NAME, APP_ROLE, "apppw") });
    // The forced DROP DATABASE in teardown can terminate a connection that is still closing (57P01); without a
    // listener that error is unhandled and fails the whole run.
    pool.on("error", () => {});
    await migrate(drizzle(pool), { migrationsFolder: "server/database/migrations" });
  }, 60_000);

  afterAll(async () => {
    await pool?.end();
    await admin?.query(`drop database if exists ${DB_NAME} with (force)`);
    await admin?.query(`drop role if exists ${APP_ROLE}`);
    await admin?.end();
  });

  describe("migrations and structural rows", () => {
    it("applies cleanly as a non-superuser database owner and is idempotent to re-run", async () => {
      await migrate(drizzle(pool), { migrationsFolder: "server/database/migrations" });
      const ext = await one(`select 1 as ok from pg_extension where extname = 'pg_trgm'`);
      expect(ext.ok).toBe(1);
    });

    it("creates unconfigured singletons and unpublished policy pages, and never any FAQ, size, or permission rows", async () => {
      const s = await one(`select * from shop_settings`);
      expect(s).toMatchObject({
        id: 1,
        delivery_fee_toman: null,
        free_delivery_threshold_toman: null,
        gift_wrap_fee_toman: null,
        tracking_url_prefix: null,
        revision: 1,
      });
      expect((await one(`select count(*)::int as n from policy_pages where published_at is null`)).n).toBe(4);
      for (const table of ["faqs", "bottle_sizes", "permissions", "brands", "perfumes", "users"]) {
        expect((await one(`select count(*)::int as n from ${table}`)).n).toBe(0);
      }
    });

    it("has a policy_pages row for every POLICY_PAGE_KEYS value", async () => {
      const rows = (await q(`select key from policy_pages`)).rows.map((r) => r.key as string);
      expect([...rows].sort()).toEqual([...POLICY_PAGE_KEYS].sort());
    });

    it("rejects a second singleton row", async () => {
      expect(await violation(q(`insert into shop_settings (id) values (2)`))).toBe("shop_settings_singleton");
    });
  });

  describe("identity", () => {
    it("normalizes uniqueness on the canonical phone and rejects non-canonical formats", async () => {
      const id = await newUser();
      const phone = (await one(`select phone_e164 from users where id = $1`, [id])).phone_e164;
      expect(await violation(q(`insert into users (phone_e164) values ($1)`, [phone]))).toBe("users_phone_e164_unique");
      expect(await violation(q(`insert into users (phone_e164) values ('09121234567')`))).toBe("users_phone_e164_format");
    });

    it("allows only one default admin and never a disabled one", async () => {
      await newUser({ isDefaultAdmin: true });
      expect(await violation(newUser({ isDefaultAdmin: true }))).toBe("users_single_default_admin_unique");
      expect(await violation(newUser({ isDefaultAdmin: true, status: "disabled" }))).toMatch(
        /users_default_admin_never_disabled|users_single_default_admin_unique/,
      );
    });

    it("allows one active OTP challenge per phone and purpose, and requires the plaintext code to be cleared when closed", async () => {
      const phone = "+989351111111";
      await q(`insert into otp_challenges (phone_e164, purpose, code, expires_at) values ($1, 'login', '01234', now() + interval '2 minutes')`, [phone]);
      expect(
        await violation(q(`insert into otp_challenges (phone_e164, purpose, code, expires_at) values ($1, 'login', '55555', now() + interval '2 minutes')`, [phone])),
      ).toBe("otp_challenges_one_active_unique");
      expect(await violation(q(`update otp_challenges set consumed_at = now() where phone_e164 = $1`, [phone]))).toBe(
        "otp_challenges_code_cleared_when_closed",
      );
      await q(`update otp_challenges set consumed_at = now(), code = null where phone_e164 = $1`, [phone]);
      expect(await violation(q(`insert into otp_challenges (phone_e164, purpose, code, expires_at) values ($1, 'login', '123', now() + interval '2 minutes')`, ["+989352222222"]))).toBe(
        "otp_challenges_code_format",
      );
      expect(await violation(q(`insert into otp_challenges (phone_e164, purpose, code, expires_at, attempt_count) values ($1, 'login', '12345', now() + interval '2 minutes', 11)`, ["+989353333333"]))).toBe(
        "otp_challenges_attempts_range",
      );
    });

    it("keeps at most one super role", async () => {
      await q(`insert into roles (name, is_super) values ('super', true)`);
      expect(await violation(q(`insert into roles (name, is_super) values ('super2', true)`))).toBe("roles_single_super_unique");
    });
  });

  describe("catalog", () => {
    it("rejects publishing an incomplete perfume at the column level but allows an incomplete draft", async () => {
      const id = await newPerfume();
      expect(await violation(q(`update perfumes set status = 'published' where id = $1`, [id]))).toBe("perfumes_published_complete");
      const brand = await newBrand();
      const slugged = await newPerfume("ok-perfume", brand);
      await q(
        `update perfumes set name_fa='ن', name_en='N', description_fa='د', description_en='D', gender='both',
           temperature='warm', status='published', published_at=now() where id = $1`,
        [slugged],
      );
      expect((await one(`select status from perfumes where id = $1`, [slugged])).status).toBe("published");
    });

    it("enforces slug uniqueness across current and historical slugs, and that a perfume only uses its own slug", async () => {
      const a = await newPerfume("alpha");
      const b = await newPerfume();
      expect(await violation(q(`insert into perfume_slugs (perfume_id, slug) values ($1, 'alpha')`, [b]))).toBe("perfume_slugs_slug_unique");
      // Change alpha -> alpha-2: the old slug stays as a redirect and still blocks reuse.
      await q(`update perfume_slugs set is_current = false where perfume_id = $1`, [a]);
      await q(`insert into perfume_slugs (perfume_id, slug) values ($1, 'alpha-2')`, [a]);
      await q(`update perfumes set slug = 'alpha-2' where id = $1`, [a]);
      expect(await violation(q(`insert into perfume_slugs (perfume_id, slug) values ($1, 'alpha')`, [b]))).toBe("perfume_slugs_slug_unique");
      expect(await violation(q(`update perfumes set slug = 'alpha' where id = $1`, [b]))).toBe("perfumes_slug_owned_fk");
      expect(await violation(q(`insert into perfume_slugs (perfume_id, slug) values ($1, 'alpha-3')`, [a]))).toBe("perfume_slugs_one_current_unique");
      expect(await violation(q(`insert into perfume_slugs (perfume_id, slug) values ($1, 'Bad Slug')`, [b]))).toBe("perfume_slugs_url_safe");
    });

    it("restricts deleting a brand, note, or occasion while a perfume references it, and allows it otherwise", async () => {
      const brand = await newBrand();
      const free = await newBrand();
      await newPerfume(null, brand);
      expect(await violation(q(`delete from brands where id = $1`, [brand]))).toBe("perfumes_brand_id_brands_id_fk");
      await q(`delete from brands where id = $1`, [free]);

      const note = (await one(`insert into scent_notes (name_fa, name_en) values ('گل', 'Rose') returning id`)).id;
      const occasion = (await one(`insert into occasions (name_fa, name_en) values ('شب', 'Evening') returning id`)).id;
      const perfume = await newPerfume();
      await q(`insert into perfume_scent_notes values ($1, $2)`, [perfume, note]);
      await q(`insert into perfume_occasions values ($1, $2)`, [perfume, occasion]);
      expect(await violation(q(`delete from scent_notes where id = $1`, [note]))).toBe("perfume_scent_notes_scent_note_id_scent_notes_id_fk");
      expect(await violation(q(`delete from occasions where id = $1`, [occasion]))).toBe("perfume_occasions_occasion_id_occasions_id_fk");
    });

    it("requires alt text whenever a taxonomy image is present", async () => {
      const media = await newMedia();
      expect(await violation(q(`insert into brands (name_en, image_media_object_id) values ('X', $1)`, [media]))).toBe("brands_image_requires_alt");
      await q(`insert into brands (name_en, image_media_object_id, image_alt_fa, image_alt_en) values ('X2', $1, 'الف', 'a')`, [media]);
    });

    it("enforces positive prices, one price per perfume and size, one primary image, and valid media", async () => {
      const perfume = await newPerfume();
      const size = await newSize(10 + phoneCounter);
      expect(await violation(q(`insert into perfume_size_prices values ($1, $2, 0)`, [perfume, size]))).toBe("perfume_size_prices_positive");
      await q(`insert into perfume_size_prices values ($1, $2, 9000000000)`, [perfume, size]); // > int4
      expect(await violation(q(`insert into perfume_size_prices values ($1, $2, 5)`, [perfume, size]))).toBe("perfume_size_prices_perfume_id_bottle_size_id_pk");

      const m1 = await newMedia();
      const m2 = await newMedia();
      await q(`insert into perfume_images (perfume_id, media_object_id, position, is_primary) values ($1, $2, 0, true)`, [perfume, m1]);
      expect(await violation(q(`insert into perfume_images (perfume_id, media_object_id, position, is_primary) values ($1, $2, 1, true)`, [perfume, m2]))).toBe(
        "perfume_images_one_primary_unique",
      );
      expect(await violation(q(`insert into media_objects (bucket, object_key, mime_type, byte_size, width, height) values ('public', 'x', 'image/gif', 10, 1, 1)`))).toBe(
        "media_objects_mime_allowed",
      );
      expect(await violation(q(`insert into media_objects (bucket, object_key, mime_type, byte_size, width, height) values ('public', 'y', 'image/png', 10485761, 1, 1)`))).toBe(
        "media_objects_size_limit",
      );
    });

    it("finds bilingual partial matches with the trigram index", async () => {
      const perfume = await newPerfume();
      await q(`update perfumes set search_text = $2 where id = $1`, [perfume, "عود شب oud evening"]);
      const fa = await q(`select id from perfumes where search_text ilike '%' || $1 || '%'`, ["عود"]);
      const en = await q(`select id from perfumes where search_text ilike '%' || $1 || '%'`, ["ven"]);
      expect(fa.rows.map((r) => r.id)).toContain(perfume);
      expect(en.rows.map((r) => r.id)).toContain(perfume);
    });
  });

  describe("favorites, reviews, events, addresses", () => {
    it("allows one active review per user and perfume, while rejected/hidden history does not block a new one", async () => {
      const user = await newUser();
      const perfume = await newPerfume();
      const insert = (status: string, reason: string | null = null) =>
        q(
          `insert into reviews (user_id, perfume_id, ranking, body, status, moderation_reason, verified_at)
           values ($1, $2, 5, 'nice', $3::review_status, $4, case when $3::review_status = 'verified' then now() end)`,
          [user, perfume, status, reason],
        );
      await insert("rejected", "spam");
      await insert("pending");
      expect(await violation(insert("pending"))).toBe("reviews_one_active_per_user_perfume_unique");
      expect(await violation(insert("verified"))).toBe("reviews_one_active_per_user_perfume_unique");
      await q(`update reviews set status = 'hidden', moderation_reason = 'abuse' where user_id = $1 and status = 'pending'`, [user]);
      await insert("pending");
    });

    it("validates review ranking, body length, and requires a reason for rejected/hidden", async () => {
      const user = await newUser();
      const perfume = await newPerfume();
      const base = `insert into reviews (user_id, perfume_id, ranking, body, status, moderation_reason) values ($1, $2,`;
      expect(await violation(q(`${base} 6, 'x', 'pending', null)`, [user, perfume]))).toBe("reviews_ranking_range");
      expect(await violation(q(`${base} 3, '   ', 'pending', null)`, [user, perfume]))).toBe("reviews_body_length");
      expect(await violation(q(`${base} 3, $3, 'pending', null)`, [user, perfume, "a".repeat(1001)]))).toBe("reviews_body_length");
      expect(await violation(q(`${base} 3, 'x', 'rejected', null)`, [user, perfume]))).toBe("reviews_reason_required");
    });

    it("dedupes Popular events per visitor, perfume and Tehran day", async () => {
      const perfume = await newPerfume();
      const visitor = randomUUID();
      const view = () =>
        q(`insert into catalog_events (kind, perfume_id, visitor_id, event_day) values ('detail_view', $1, $2, '2026-10-17')`, [perfume, visitor]);
      const search = (query: string) =>
        q(`insert into catalog_events (kind, perfume_id, visitor_id, normalized_query, event_day) values ('search_appearance', $1, $2, $3, '2026-10-17')`, [perfume, visitor, query]);
      await view();
      expect(await violation(view())).toBe("catalog_events_detail_view_daily_unique");
      await search("oud");
      expect(await violation(search("oud"))).toBe("catalog_events_search_daily_unique");
      await search("rose");
      expect(
        await violation(q(`insert into catalog_events (kind, perfume_id, visitor_id, event_day) values ('search_appearance', $1, $2, '2026-10-17')`, [perfume, visitor])),
      ).toBe("catalog_events_query_matches_kind");
    });

    it("allows one default address per user and a 10-digit postal code", async () => {
      const user = await newUser();
      const insert = (postal: string, def: boolean) =>
        q(`insert into addresses (user_id, province, city, postal_code, address_text, recipient_phone, is_default) values ($1, 'tehran', 'T', $2, 'a', '+989120000000', $3)`, [user, postal, def]);
      await insert("1234567890", true);
      expect(await violation(insert("1234567891", true))).toBe("addresses_one_default_per_user_unique");
      expect(await violation(insert("123", false))).toBe("addresses_postal_code_format");
      await insert("1234567892", false);
    });
  });

  describe("province keys (migration 0022)", () => {
    const CHECKS = [
      ["addresses", "addresses_province_key"],
      ["orders", "orders_delivery_province_key"],
      ["order_delivery_corrections", "order_delivery_corrections_province_key"],
    ] as const;
    const mapping = () => readFileSync("server/database/migrations/0022_province-keys.sql", "utf8").split("--> statement-breakpoint")[0]!;

    it("refuses anything but a province key in addresses, orders and delivery corrections", async () => {
      const user = await newUser();
      const address = (province: string) =>
        q(`insert into addresses (user_id, province, city, postal_code, address_text, recipient_phone) values ($1, $2, 'T', '1234567890', 'a', '+989120000000')`, [user, province]);
      expect(await violation(address("Tehran"))).toBe("addresses_province_key");
      expect(await violation(address("تهران"))).toBe("addresses_province_key");
      await address("tehran");
      // newOrder predates the promotion snapshot columns, so this test inserts its own order.
      const order = (
        await q(
          `insert into orders (user_id, state, checkout_locale, purchaser_given_name, purchaser_family_name, purchaser_phone_snapshot,
             delivery_province, delivery_city, delivery_postal_code, delivery_address_text, recipient_phone, merchandise_subtotal_toman,
             list_subtotal_toman, promotion_savings_toman, discount_toman, delivery_base_fee_toman, free_delivery_threshold_toman,
             qualifying_subtotal_toman, free_delivery_applied, delivery_charge_toman, gift_wrap_selected, gift_wrap_fee_toman, payable_total_toman)
           values ($1, 'pending_payment', 'fa', 'A', 'B', '+989120000000', 'tehran', 'T', '1234567890', 'a', '+989120000001',
             1000000, 1000000, 0, 0, 50000, 5000000, 1000000, false, 50000, false, 0, 1050000)
           returning id`,
          [user],
        )
      ).rows[0] as { id: string };
      expect(await violation(q(`update orders set delivery_province = 'Tehran' where id = $1`, [order.id]))).toBe("orders_delivery_province_key");
      expect(await violation(q(`update orders set delivery_province = 'fars' where id = $1`, [order.id]))).toBe("NO_ERROR");
      expect(
        await violation(
          q(`insert into order_delivery_corrections (order_id, corrected_by, reason, delivery_province, delivery_city, delivery_postal_code, delivery_address_text, recipient_phone) values ($1, $2, 'typo', 'Shiraz', 'C', '1234567890', 'a', '+989120000009')`, [order.id, user]),
        ),
      ).toBe("order_delivery_corrections_province_key");
    });

    it("maps free text in either language to keys, and stops listing every row it cannot match", async () => {
      const client = await pool.connect();
      try {
        await client.query("begin");
        for (const [table, name] of CHECKS) await client.query(`alter table ${table} drop constraint ${name}`);
        const user = (await client.query(`insert into users (phone_e164) values ('+989120007777') returning id`)).rows[0].id as string;
        const address = async (province: string, n: number) =>
          (await client.query(`insert into addresses (user_id, province, city, postal_code, address_text, recipient_phone) values ($1, $2, 'T', $3, 'a', '+989120000000') returning id`, [user, province, `100000000${n}`])).rows[0].id as string;
        const ids = [
          await address("تهران", 1),
          await address("  Fars ", 2),
          await address("خراسان\u200cرضوی", 3),
          await address("خراسان  شمالی", 4),
          await address("يزد", 5),
          await address("كرمان", 6),
          await address("tehran", 7),
        ];
        await client.query("savepoint before_unmatched");
        await client.query(mapping());
        const keys = (await client.query(`select province from addresses where id = any($1) order by postal_code`, [ids])).rows.map((row) => row.province);
        expect(keys).toEqual(["tehran", "fars", "razavi-khorasan", "north-khorasan", "yazd", "kerman", "tehran"]);

        // A province it cannot match stops the migration, naming the row; nothing is converted.
        await client.query("rollback to savepoint before_unmatched");
        const stray = await address("Atlantis", 8);
        const failure = await client.query(mapping()).then(() => null, (error: Error) => error.message);
        expect(failure).toContain("Province migration stopped");
        expect(failure).toContain(`addresses ${stray}: 'Atlantis'`);
        expect(failure).not.toContain("Fars");
      } finally {
        await client.query("rollback");
        client.release();
      }
    });
  });

  describe("orders", () => {
    it("starts order numbers at 100001, increases them, and refuses client-supplied numbers", async () => {
      const user = await newUser();
      const first = await newOrder(user);
      const second = await newOrder(user);
      expect(Number(first.order_number)).toBeGreaterThanOrEqual(100001);
      expect(Number(second.order_number)).toBe(Number(first.order_number) + 1);
      expect(await violation(q(`update orders set order_number = 5 where id = $1`, [first.id]))).toMatch(/can only be updated to DEFAULT/i);
    });

    it("keeps the payable total consistent with its components and validates discount snapshots", async () => {
      const user = await newUser();
      expect(await violation(newOrder(user, { payable: 1 }))).toBe("orders_payable_total_consistent");
      expect(await violation(newOrder(user, { discount: 100, payable: 1_049_900 }))).toBe("orders_discount_snapshot_complete");
      expect(await violation(newOrder(user, { state: "paid" }))).toBe("orders_paid_at_matches_state");
      expect(await violation(newOrder(user, { state: "expired", paidAt: new Date() }))).toBe("orders_unpaid_terminal_states_have_no_paid_at");
      await newOrder(user, { state: "cancelled" }); // cancelled before paying
      await newOrder(user, { state: "cancelled", paidAt: new Date() }); // cancelled after paying
    });

    it("limits item quantity to 1-5, keeps line subtotals exact, and blocks deleting media shown by an order line", async () => {
      const user = await newUser();
      const order = await newOrder(user);
      const perfume = await newPerfume("line-perfume");
      const size = await newSize(200 + phoneCounter);
      const media = await newMedia();
      const insert = (qty: number, subtotal: number) =>
        q(
          `insert into order_items (order_id, perfume_id, bottle_size_id, perfume_slug, perfume_name_fa, perfume_name_en,
             size_ml, unit_price_toman, list_unit_price_toman, quantity, line_subtotal_toman, image_media_object_id, image_object_key)
           values ($1, $2, $3, 'line-perfume', 'ن', 'N', 30, 100, 100, $4, $5, $6, 'k')`,
          [order.id, perfume, size, qty, subtotal, media],
        );
      expect(await violation(insert(6, 600))).toBe("order_items_quantity_range");
      expect(await violation(insert(0, 0))).toBe("order_items_quantity_range");
      expect(await violation(insert(2, 999))).toBe("order_items_subtotal_consistent");
      await insert(2, 200);
      expect(await violation(insert(1, 100))).toBe("order_items_line_unique");
      expect(await violation(q(`delete from media_objects where id = $1`, [media]))).toBe("order_items_image_media_object_id_media_objects_id_fk");
    });

    it("allows a single pending cancellation request per order and a consistent decision record", async () => {
      const user = await newUser();
      const admin = await newUser();
      const order = await newOrder(user, { state: "paid", paidAt: new Date() });
      const request = () => q(`insert into order_cancellation_requests (order_id, requested_by, reason) values ($1, $2, 'changed mind')`, [order.id, user]);
      await request();
      expect(await violation(request())).toBe("order_cancellation_requests_one_pending_unique");
      expect(await violation(q(`update order_cancellation_requests set status = 'rejected', decided_by = $2, decided_at = now() where order_id = $1`, [order.id, admin]))).toBe(
        "order_cancellation_requests_rejection_reason",
      );
      await q(`update order_cancellation_requests set status = 'rejected', decided_by = $2, decided_at = now(), rejection_reason = 'shipped soon' where order_id = $1`, [order.id, admin]);
      await request(); // a new request after a rejection is allowed
    });

    it("keeps checkout quotes single-use", async () => {
      const user = await newUser();
      const order = await newOrder(user);
      const quote = () =>
        one<{ id: string }>(
          `insert into checkout_quotes (user_id, token_hash, fingerprint, total_toman, settings_revision, locale, expires_at)
           values ($1, $2, 'fp', 1050000, 1, 'fa', now() + interval '5 minutes') returning id`,
          [user, randomUUID()],
        );
      const first = await quote();
      const second = await quote();
      await q(`update checkout_quotes set order_id = $2 where id = $1`, [first.id, order.id]);
      expect(await violation(q(`update checkout_quotes set order_id = $2 where id = $1`, [second.id, order.id]))).toBe("checkout_quotes_order_unique");
    });

    it("records append-only state history", async () => {
      const user = await newUser();
      const order = await newOrder(user);
      await q(`insert into order_state_history (order_id, from_state, to_state, actor_type, actor_user_id) values ($1, null, 'pending_payment', 'user', $2)`, [order.id, user]);
      expect(await violation(q(`update order_state_history set reason = 'x' where order_id = $1`, [order.id]))).toMatch(/append-only/);
      expect(await violation(q(`delete from order_state_history where order_id = $1`, [order.id]))).toMatch(/append-only/);
      expect(await violation(q(`truncate order_state_history`))).toMatch(/append-only/);
      expect(await violation(q(`insert into order_state_history (order_id, to_state, actor_type) values ($1, 'paid', 'admin')`, [order.id]))).toBe(
        "order_state_history_actor_consistent",
      );
    });
  });

  describe("payments", () => {
    it("records the shopper's locale on every payment intent: fa or en, never missing", async () => {
      const user = await newUser();
      const insert = (locale: string | null) =>
        q(`insert into payment_intents (kind, user_id, amount_toman, locale, deadline_at) values ('wallet_topup', $1, 1000, $2, now()) returning id`, [user, locale]);
      await expect(insert("fa")).resolves.toBeDefined();
      await expect(insert("en")).resolves.toBeDefined();
      await expect(insert(null)).rejects.toThrow(/null value in column "locale"/);
      await expect(insert("de")).rejects.toThrow(/invalid input value for enum locale/);
      const column = await one<{ is_nullable: string; column_default: string | null }>(
        `select is_nullable, column_default from information_schema.columns where table_name = 'payment_intents' and column_name = 'locale'`,
      );
      expect(column).toEqual({ is_nullable: "NO", column_default: null });
    });

    async function intent(userId: string, orderId: string | null = null) {
      return (
        await one<{ id: string }>(
          `insert into payment_intents (kind, user_id, order_id, amount_toman, locale, deadline_at)
           values ($1, $2, $3, 1000, 'fa', now() + interval '15 minutes') returning id`,
          [orderId ? "order" : "wallet_topup", userId, orderId],
        )
      ).id;
    }
    const attempt = (intentId: string, seq: number, authority: string, current = true, status = "redirected") =>
      q(
        `insert into payment_attempts (intent_id, provider, sequence, idempotency_key, status, is_current, authority, amount_toman)
         values ($1, 'zarinpal', $2, $3, $4, $5, $6, 1000)`,
        [intentId, seq, randomUUID(), status, current, authority],
      );

    it("ties an order intent to one order, a top-up intent to none, and caps shopper redirects at three", async () => {
      const user = await newUser();
      const order = await newOrder(user);
      const id = await intent(user, order.id);
      expect(await violation(intent(user, order.id))).toBe("payment_intents_order_unique");
      expect(await violation(q(`insert into payment_intents (kind, user_id, amount_toman, locale, deadline_at) values ('order', $1, 1, 'fa', now())`, [user]))).toBe(
        "payment_intents_order_link_matches_kind",
      );
      expect(await violation(q(`update payment_intents set redirect_count = 4 where id = $1`, [id]))).toBe("payment_intents_redirect_cap");
      await intent(user);
      await intent(user); // several open top-ups are allowed
    });

    it("keeps one current attempt per intent, unique authorities, and verified success evidence", async () => {
      const user = await newUser();
      const id = await intent(user);
      await attempt(id, 1, `AUTH-${id}-1`);
      expect(await violation(attempt(id, 2, `AUTH-${id}-2`))).toBe("payment_attempts_one_current_unique");
      await q(`update payment_attempts set is_current = false, status = 'superseded' where intent_id = $1`, [id]);
      await attempt(id, 2, `AUTH-${id}-2`);
      expect(await violation(attempt(id, 2, `AUTH-${id}-x`, false, "failed"))).toBe("payment_attempts_intent_sequence_unique");
      expect(await violation(attempt(id, 3, `AUTH-${id}-1`, false, "failed"))).toBe("payment_attempts_provider_authority_unique");
      expect(await violation(attempt(id, 4, `AUTH-${id}-4`, false, "failed"))).toBe("payment_attempts_sequence_range");
      expect(await violation(q(`update payment_attempts set status = 'succeeded' where intent_id = $1 and sequence = 2`, [id]))).toBe(
        "payment_attempts_succeeded_is_verified",
      );
      expect(await violation(q(`update payment_attempts set status = 'superseded' where intent_id = $1 and sequence = 2`, [id]))).toBe(
        "payment_attempts_superseded_not_current",
      );
    });

    const openCase = (intentId: string, attemptId: string, kind = "wallet_topup", expected = 1000) =>
      q(
        `insert into payment_reconciliation_cases (payment_intent_id, payment_attempt_id, intent_kind, expected_amount_toman, reason)
         values ($1, $2, $3, $4, 'no_callback')`,
        [intentId, attemptId, kind, expected],
      );
    const resolveCase = (attemptId: string, resolution: string, adminId: string, extra: Record<string, unknown> = {}) =>
      q(
        `update payment_reconciliation_cases set status = 'resolved', resolution = $2, resolved_by = $3, resolved_at = now(),
           evidence_reference = 'portal-123', resolution_reason = 'checked portal',
           confirmed_amount_toman = $4, amount_mismatch_reason = $5, wallet_ledger_entry_id = $6
         where payment_attempt_id = $1`,
        [attemptId, resolution, adminId, extra.confirmed ?? null, extra.mismatch ?? null, extra.ledger ?? null],
      );
    const attemptIdOf = async (intentId: string) => (await one(`select id from payment_attempts where intent_id = $1 order by sequence limit 1`, [intentId])).id;
    const lateCredit = async (userId: string, intentId: string, amount: number) => {
      const wallet = (await one(`select id from wallet_accounts where user_id = $1`, [userId]))?.id ?? (await newWallet(userId));
      return (
        await one(
          `insert into wallet_ledger_entries (wallet_account_id, type, amount_toman, balance_after_toman, payment_intent_id, idempotency_key)
           values ($1, 'late_topup_credit', $2, $2, $3, $4) returning id`,
          [wallet, amount, intentId, randomUUID()],
        )
      ).id;
    };

    it("reconciliation cases are one per attempt and resolved only with evidence, actor and the right outcome fields", async () => {
      const user = await newUser();
      const adminId = await newUser();
      const id = await intent(user);
      await attempt(id, 1, `AUTH-R-${id}`);
      const attemptId = await attemptIdOf(id);
      await openCase(id, attemptId);
      expect(await violation(openCase(id, attemptId))).toBe("payment_reconciliation_cases_attempt_unique");
      expect(await violation(q(`update payment_reconciliation_cases set status = 'resolved', resolution = 'no_funds_received', resolved_by = $2, resolved_at = now() where payment_attempt_id = $1`, [attemptId, adminId]))).toBe(
        "payment_reconciliation_cases_resolution_consistent",
      );
      // wallet_credit without a ledger entry is rejected
      expect(await violation(resolveCase(attemptId, "wallet_credit", adminId, { confirmed: 1000 }))).toBe("payment_reconciliation_cases_outcome_fields");
      await resolveCase(attemptId, "no_funds_received", adminId);
    });

    it("ties a case to an attempt of the same intent, with a verified intent kind and expected amount", async () => {
      const user = await newUser();
      const a = await intent(user);
      const b = await intent(user);
      await attempt(a, 1, `AUTH-A-${a}`);
      await attempt(b, 1, `AUTH-B-${b}`);
      const attemptA = await attemptIdOf(a);
      expect(await violation(openCase(b, attemptA))).toBe("payment_reconciliation_cases_attempt_fk");
      expect(await violation(openCase(a, attemptA, "order"))).toBe("payment_reconciliation_cases_intent_fk");
      expect(await violation(openCase(a, attemptA, "wallet_topup", 999))).toBe("payment_reconciliation_cases_attempt_fk");
      await openCase(a, attemptA);
    });

    it("allows a wallet credit only for a top-up, for exactly the ledger amount, and requires a reason when the amount differs", async () => {
      const user = await newUser();
      const adminId = await newUser();
      const topup = await intent(user);
      await attempt(topup, 1, `AUTH-T-${topup}`);
      const topupAttempt = await attemptIdOf(topup);
      await openCase(topup, topupAttempt);

      const ledgerEqual = await lateCredit(user, topup, 1000);
      // credited amount must be exactly the confirmed amount
      expect(await violation(resolveCase(topupAttempt, "wallet_credit", adminId, { confirmed: 900, mismatch: "bank fee", ledger: ledgerEqual }))).toBe(
        "payment_reconciliation_cases_ledger_fk",
      );
      await resolveCase(topupAttempt, "wallet_credit", adminId, { confirmed: 1000, ledger: ledgerEqual });

      // a different received amount needs an explicit mismatch reason
      const other = await intent(user);
      await attempt(other, 1, `AUTH-O-${other}`);
      const otherAttempt = await attemptIdOf(other);
      await openCase(other, otherAttempt);
      const ledgerLess = await lateCredit(user, other, 900);
      expect(await violation(resolveCase(otherAttempt, "wallet_credit", adminId, { confirmed: 900, ledger: ledgerLess }))).toBe(
        "payment_reconciliation_cases_mismatch_reason",
      );
      await resolveCase(otherAttempt, "wallet_credit", adminId, { confirmed: 900, mismatch: "bank fee deducted", ledger: ledgerLess });

      // an order payment can never be resolved as a wallet credit
      const order = await newOrder(user, { state: "expired" });
      const orderIntent = await intent(user, order.id);
      await attempt(orderIntent, 1, `AUTH-X-${orderIntent}`);
      const orderAttempt = await attemptIdOf(orderIntent);
      await openCase(orderIntent, orderAttempt, "order");
      const orderLedger = await lateCredit(user, orderIntent, 1000);
      expect(await violation(resolveCase(orderAttempt, "wallet_credit", adminId, { confirmed: 1000, ledger: orderLedger }))).toBe(
        "payment_reconciliation_cases_outcome_fields",
      );
    });

    it("refund records require a ledger entry (wallet) or a destination and reference (bank) before completion", async () => {
      const user = await newUser();
      const adminId = await newUser();
      const order = await newOrder(user, { state: "cancelled", paidAt: new Date() });
      const destination = (
        await one(`insert into refund_destinations (user_id, kind, envelope) values ($1, 'iban', '\\x0102'::bytea) returning id`, [user])
      ).id;
      await q(`insert into order_refunds (order_id, amount_toman, method, approved_by) values ($1, 1050000, 'bank_transfer', $2)`, [order.id, adminId]);
      expect(await violation(q(`insert into order_refunds (order_id, amount_toman, method, approved_by) values ($1, 1050000, 'wallet', $2)`, [order.id, adminId]))).toBe(
        "order_refunds_order_unique",
      );
      expect(await violation(q(`update order_refunds set completed_at = now(), completed_by = $2 where order_id = $1`, [order.id, adminId]))).toBe(
        "order_refunds_completion_consistent",
      );
      await q(
        `update order_refunds set refund_destination_id = $3, completed_at = now(), completed_by = $2, external_reference = 'TRX-1' where order_id = $1`,
        [order.id, adminId, destination],
      );
    });
  });

  describe("wallet", () => {
    it("never lets available-to-spend go negative and keeps counters non-negative", async () => {
      const user = await newUser();
      const wallet = await newWallet(user);
      expect(await violation(newWallet(user))).toBe("wallet_accounts_user_unique");
      await q(`update wallet_accounts set posted_balance_toman = 500000 where id = $1`, [wallet]);
      await q(`update wallet_accounts set held_total_toman = 200000 where id = $1`, [wallet]);
      expect(await violation(q(`update wallet_accounts set held_total_toman = 500001 where id = $1`, [wallet]))).toBe("wallet_accounts_available_nonnegative");
      expect(await violation(q(`update wallet_accounts set posted_balance_toman = 100000 where id = $1`, [wallet]))).toBe("wallet_accounts_available_nonnegative");
      expect(await violation(q(`update wallet_accounts set posted_balance_toman = -1, held_total_toman = 0 where id = $1`, [wallet]))).toMatch(
        /wallet_accounts_(posted|available)_nonnegative/,
      );
    });

    it("allows exactly one hold, one order debit, and one refund credit per order, and is idempotent by key", async () => {
      const user = await newUser();
      const wallet = await newWallet(user);
      const order = await newOrder(user);
      await q(`insert into wallet_holds (wallet_account_id, order_id, amount_toman) values ($1, $2, 1000)`, [wallet, order.id]);
      expect(await violation(q(`insert into wallet_holds (wallet_account_id, order_id, amount_toman) values ($1, $2, 1000)`, [wallet, order.id]))).toBe("wallet_holds_order_unique");
      expect(await violation(q(`update wallet_holds set status = 'released' where order_id = $1`, [order.id]))).toBe("wallet_holds_resolved_matches_status");
      await q(`update wallet_holds set status = 'released', resolved_at = now() where order_id = $1`, [order.id]);

      const ledger = (type: string, amount: number, key: string, extra: { order?: string } = {}) =>
        q(
          `insert into wallet_ledger_entries (wallet_account_id, type, amount_toman, balance_after_toman, order_id, idempotency_key)
           values ($1, $2, $3, 5000, $4, $5)`,
          [wallet, type, amount, extra.order ?? null, key],
        );
      await ledger("order_debit", -1000, "debit-1", { order: order.id });
      expect(await violation(ledger("order_debit", -1000, "debit-2", { order: order.id }))).toBe("wallet_ledger_entries_one_order_debit_unique");
      expect(await violation(ledger("order_debit", -1000, "debit-1", { order: order.id }))).toBe("wallet_ledger_entries_idempotency_key_unique");
      expect(await violation(ledger("order_debit", 1000, "debit-3", { order: order.id }))).toBe("wallet_ledger_entries_sign_matches_type");
      await ledger("refund_credit", 1050, "refund-1", { order: order.id });
      expect(await violation(ledger("refund_credit", 1050, "refund-2", { order: order.id }))).toBe("wallet_ledger_entries_one_refund_credit_unique");
      expect(await violation(ledger("adjustment", 10, "adj-1"))).toBe("wallet_ledger_entries_links_match_type");
    });

    it("credits a top-up intent at most once, whether by verified success or by reconciliation", async () => {
      const user = await newUser();
      const wallet = await newWallet(user);
      const intentId = (
        await one(`insert into payment_intents (kind, user_id, amount_toman, locale, deadline_at) values ('wallet_topup', $1, 1000, 'fa', now()) returning id`, [user])
      ).id;
      const credit = (type: string, key: string) =>
        q(
          `insert into wallet_ledger_entries (wallet_account_id, type, amount_toman, balance_after_toman, payment_intent_id, idempotency_key)
           values ($1, $2, 1000, 1000, $3, $4)`,
          [wallet, type, intentId, key],
        );
      await credit("late_topup_credit", "topup-1");
      expect(await violation(credit("topup_credit", "topup-2"))).toBe("wallet_ledger_entries_one_topup_credit_unique");
    });

    it("makes the ledger and the audit log immutable", async () => {
      const user = await newUser();
      const wallet = await newWallet(user);
      await q(
        `insert into wallet_ledger_entries (wallet_account_id, type, amount_toman, balance_after_toman, actor_user_id, reason, idempotency_key)
         values ($1, 'adjustment', 500, 500, $2, 'goodwill', 'immutable-1')`,
        [wallet, user],
      );
      expect(await violation(q(`update wallet_ledger_entries set amount_toman = 1 where idempotency_key = 'immutable-1'`))).toMatch(/append-only/);
      expect(await violation(q(`delete from wallet_ledger_entries where idempotency_key = 'immutable-1'`))).toMatch(/append-only/);
      // Postgres itself refuses TRUNCATE of a table referenced by foreign keys; the trigger covers the rest.
      expect(await violation(q(`truncate wallet_ledger_entries`))).toMatch(/append-only|foreign key/);

      await q(`insert into admin_audit_events (actor_user_id, action, entity_type, entity_id, outcome) values ($1, 'x', 'order', '1', 'success')`, [user]);
      expect(await violation(q(`update admin_audit_events set action = 'y'`))).toMatch(/append-only/);
      expect(await violation(q(`delete from admin_audit_events`))).toMatch(/append-only/);
      expect(await violation(q(`truncate admin_audit_events`))).toMatch(/append-only/);
    });
  });

  describe("discounts", () => {
    async function code(max: number | null = null, text = `CODE-${randomUUID().slice(0, 8)}`) {
      return (
        await one<{ id: string; code: string }>(
          `insert into discount_codes (code, percentage, starts_at, ends_at, max_redemptions)
           values ($1, 10, now(), now() + interval '1 day', $2) returning id, code`,
          [text, max],
        )
      );
    }

    it("stores codes trimmed and unique case-insensitively, with valid percentage and window", async () => {
      const c = await code(null, "Summer");
      expect(await violation(code(null, "SUMMER"))).toBe("discount_codes_code_lower_unique");
      expect(await violation(code(null, " padded "))).toBe("discount_codes_code_trimmed");
      expect(await violation(q(`update discount_codes set percentage = 100 where id = $1`, [c.id]))).toBe("discount_codes_percentage_range");
      expect(await violation(q(`update discount_codes set ends_at = starts_at where id = $1`, [c.id]))).toBe("discount_codes_window_order");
    });

    it("enforces the global cap through the counter and one use per user, and frees both on release", async () => {
      const c = await code(1);
      const u1 = await newUser();
      const u2 = await newUser();
      const o1 = await newOrder(u1);
      const o2 = await newOrder(u1);
      const reserve = (userId: string, orderId: string) =>
        q(`insert into discount_reservations (discount_code_id, user_id, order_id) values ($1, $2, $3)`, [c.id, userId, orderId]);

      await reserve(u1, o1.id);
      await q(`update discount_codes set used_count = used_count + 1 where id = $1`, [c.id]);
      expect(await violation(q(`update discount_codes set used_count = used_count + 1 where id = $1`, [c.id]))).toBe("discount_codes_used_within_cap");
      expect(await violation(reserve(u1, o2.id))).toBe("discount_reservations_one_use_per_user_unique");

      await q(`update discount_reservations set status = 'released', resolved_at = now() where order_id = $1`, [o1.id]);
      await q(`update discount_codes set used_count = used_count - 1 where id = $1`, [c.id]);
      await reserve(u1, o2.id);
      const o3 = await newOrder(u2);
      expect(await violation(reserve(u2, o3.id))).toBe("NO_ERROR"); // the cap is enforced by the counter, not by this row
    });
  });

  describe("content, notifications, telegram", () => {
    it("requires both locales to publish a policy page and keeps About all-or-nothing", async () => {
      expect(await violation(q(`update policy_pages set body_html_fa = '<p>x</p>', published_at = now() where key = 'terms'`))).toBe(
        "policy_pages_published_has_both_locales",
      );
      await q(`update policy_pages set body_html_fa = '<p>x</p>', body_html_en = '<p>y</p>', published_at = now() where key = 'terms'`);
      expect(await violation(q(`update shop_about set excerpt_fa = 'a'`))).toBe("shop_about_all_or_nothing");
      await q(`update shop_about set excerpt_fa='a', excerpt_en='b', body_html_fa='c', body_html_en='d'`);
    });

    it("validates commercial settings: a saved zero delivery fee is allowed, a zero threshold or gift-wrap fee is not", async () => {
      await q(`update shop_settings set delivery_fee_toman = 0, free_delivery_threshold_toman = 1000000, revision = revision + 1`);
      expect(await violation(q(`update shop_settings set free_delivery_threshold_toman = 0`))).toBe("shop_settings_threshold_positive");
      expect(await violation(q(`update shop_settings set gift_wrap_fee_toman = 0`))).toBe("shop_settings_gift_wrap_positive");
      expect(await violation(q(`update shop_settings set delivery_fee_toman = -1`))).toBe("shop_settings_delivery_fee_nonnegative");
      expect(await violation(q(`update shop_settings set tracking_url_prefix = 'ftp://x'`))).toBe("shop_settings_tracking_prefix_scheme");
      await q(`update shop_settings set tracking_url_prefix = 'https://tracking.post.ir/q='`);
    });

    it("dedupes notifications and outbox rows, limits tokens to three, and tracks per-admin read state", async () => {
      await q(`insert into permissions (key) values ('moderate-reviews')`);
      const n = await one<{ id: string }>(
        `insert into notifications (type, required_permission, source_entity_type, source_entity_id, dedupe_key)
         values ('review_pending', 'moderate-reviews', 'review', 'r1', 'review_pending:r1') returning id`,
      );
      expect(
        await violation(
          q(`insert into notifications (type, required_permission, source_entity_type, source_entity_id, dedupe_key) values ('review_pending', 'moderate-reviews', 'review', 'r1', 'review_pending:r1')`),
        ),
      ).toBe("notifications_dedupe_key_unique");
      const a1 = await newUser();
      const a2 = await newUser();
      await q(`insert into admin_notification_reads (notification_id, admin_user_id) values ($1, $2)`, [n.id, a1]);
      expect(await violation(q(`insert into admin_notification_reads (notification_id, admin_user_id) values ($1, $2)`, [n.id, a1]))).toBe(
        "admin_notification_reads_notification_id_admin_user_id_pk",
      );
      await q(`insert into admin_notification_reads (notification_id, admin_user_id) values ($1, $2)`, [n.id, a2]);
      expect((await one(`select resolved_at from notifications where id = $1`, [n.id])).resolved_at).toBeNull();

      const outbox = (key: string, tokens: string[] | null) =>
        q(`insert into notification_outbox (dedupe_key, channel, event_key, locale, recipient, tokens, source_entity_type, source_entity_id) values ($1, 'sms', 'order_paid', 'fa', '+989120000000', $2, 'order', 'o1')`, [key, tokens]);
      await outbox("sms:order_paid:o1", ["a", "b", "c"]);
      expect(await violation(outbox("sms:order_paid:o1", null))).toBe("notification_outbox_dedupe_key_unique");
      expect(await violation(outbox("sms:order_paid:o2", ["a", "b", "c", "d"]))).toBe("notification_outbox_token_limit");
      expect(await violation(q(`update notification_outbox set status = 'delivered' where dedupe_key = 'sms:order_paid:o1'`))).toBe("notification_outbox_status_timestamps");
    });

    it("allows one active Telegram binding per admin and per Telegram identity", async () => {
      const a1 = await newUser();
      const a2 = await newUser();
      const bind = (admin: string, tg: number) =>
        q(`insert into admin_telegram_bindings (admin_user_id, telegram_user_id, chat_id, phone_e164) values ($1, $2, $2, '+989121234567')`, [admin, tg]);
      await bind(a1, 111);
      expect(await violation(bind(a1, 222))).toBe("admin_telegram_bindings_one_active_per_admin_unique");
      expect(await violation(bind(a2, 111))).toBe("admin_telegram_bindings_one_active_per_telegram_unique");
      await q(`update admin_telegram_bindings set status = 'invalidated', ended_at = now(), ended_reason = 'rebind' where admin_user_id = $1`, [a1]);
      await bind(a1, 222);
    });

    it("keeps FAQ positions free of uniqueness so a reorder can rewrite them in one transaction", async () => {
      await q(`insert into faqs (position, question_fa, question_en, answer_fa, answer_en) values (0, 'س', 'q', 'ج', 'a'), (0, 's', 'q2', 'j', 'a2')`);
      expect(await violation(q(`insert into faqs (position, question_fa, question_en, answer_fa, answer_en) values (1, ' ', 'q', 'ج', 'a')`))).toBe("faqs_not_blank");
    });
  });

  describe("money range", () => {
    it("stores Toman values above the 32-bit integer range", async () => {
      const user = await newUser();
      const big = 5_000_000_000;
      const order = await newOrder(user, { merchandise: big, payable: big + 50_000 });
      const row = await one(`select merchandise_subtotal_toman from orders where id = $1`, [order.id]);
      expect(Number(row.merchandise_subtotal_toman)).toBe(big);
    });
  });
});
