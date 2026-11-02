import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { assertPerfDatabase } from "./analytics-perf-lib";

// Development-only seed for the analytics budget (`.specs/admin-analytics/spec.md` "Performance budget"; GitHub #380):
// 3 years of orders at 300 paid orders a day, 200k users and 2k perfumes, in a throwaway `*_perf` database that it creates
// and migrates itself. It refuses anything but APP_ENV=local, a local host and a `_perf` database name, and it drops the
// database first, so a rerun starts clean. Never point it at staging or production.
//
//   APP_ENV=local PERF_DATABASE_URL=postgresql://…@127.0.0.1:54320/perfume_shop_perf \
//   PERF_DATABASE_ADMIN_URL=postgresql://…@127.0.0.1:54320/postgres pnpm perf:seed

const DAYS = 1096;
const PAID_PER_DAY = 300;
const UNPAID_PER_DAY = 100;
const TOTAL_ORDERS = DAYS * (PAID_PER_DAY + UNPAID_PER_DAY);
const USERS = 200_000;
const PERFUMES = 2_000;
const PUBLISHED = 1_700;
const BRANDS = 150;

const { database } = assertPerfDatabase({ appEnv: process.env.APP_ENV, databaseUrl: process.env.PERF_DATABASE_URL });
const adminUrl = process.env.PERF_DATABASE_ADMIN_URL;
if (!adminUrl) throw new Error("PERF_DATABASE_ADMIN_URL (a maintenance connection to the same local server) is required.");

const PROVINCES = ["east-azerbaijan", "west-azerbaijan", "ardabil", "isfahan", "alborz", "ilam", "bushehr", "tehran", "chaharmahal-and-bakhtiari", "south-khorasan", "razavi-khorasan", "north-khorasan", "khuzestan", "zanjan", "semnan", "sistan-and-baluchestan", "fars", "qazvin", "qom", "kurdistan", "kerman", "kermanshah", "kohgiluyeh-and-boyer-ahmad", "golestan", "gilan", "lorestan", "mazandaran", "markazi", "hormozgan", "hamadan", "yazd"];

const started = Date.now();
const log = (message: string) => console.log(`[${((Date.now() - started) / 1000).toFixed(0).padStart(4)}s] ${message}`);

const admin = new pg.Client({ connectionString: adminUrl });
await admin.connect();
await admin.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
await admin.query(`CREATE DATABASE "${database}"`);
await admin.end();
log(`created ${database}`);

const pool = new pg.Pool({ connectionString: process.env.PERF_DATABASE_URL, max: 2 });
await migrate(drizzle(pool), { migrationsFolder: "server/database/migrations" });
log("migrated");

const client = await pool.connect();
const run = async (label: string, sql: string, params: unknown[] = []) => {
  const result = await client.query(sql, params);
  log(`${label}${result.rowCount ? ` (${result.rowCount} rows)` : ""}`);
};

// Bulk loads skip row triggers (append-only history, derived counters); every constraint of the rows themselves still applies.
await client.query("SET session_replication_role = replica");
const span = `interval '${DAYS} days'`;
const start = `(now() - ${span})`;

await run("bottle sizes", "INSERT INTO bottle_sizes (size_ml, enabled) VALUES (10,true),(30,true),(50,true),(100,true),(200,true)");
await run("media", "INSERT INTO media_objects (bucket, object_key, mime_type, byte_size, width, height) VALUES ('public','perf/seed.webp','image/webp',1000,600,800)");
await run("brands", `INSERT INTO brands (name_en, search_text) SELECT 'Perf brand ' || i, '' FROM generate_series(1, ${BRANDS}) i`);
await run(
  "perfumes",
  `INSERT INTO perfumes (slug, name_fa, name_en, description_fa, description_en, brand_id, gender, temperature, status, availability, published_at, search_text, created_at)
   SELECT 'perf-' || i, 'عطر ' || i, 'Perf perfume ' || i, 'd', 'd',
     (SELECT id FROM brands ORDER BY name_en OFFSET (i % ${BRANDS}) LIMIT 1),
     (ARRAY['women','men','both'])[1 + i % 3]::perfume_gender, (ARRAY['cold','warm'])[1 + i % 2]::perfume_temperature,
     CASE WHEN i <= ${PUBLISHED} THEN 'published' WHEN i <= ${PUBLISHED + 150} THEN 'draft' ELSE 'archived' END::perfume_status,
     CASE WHEN i % 40 = 0 THEN 'unavailable' ELSE 'available' END::perfume_availability,
     CASE WHEN i <= ${PUBLISHED} OR i > ${PUBLISHED + 150} THEN ${start} + (i::float / ${PERFUMES}) * ${span} END, '',
     ${start} + (i::float / ${PERFUMES}) * ${span}
   FROM generate_series(1, ${PERFUMES}) i`,
);
await run("perfume_size_prices", `INSERT INTO perfume_size_prices (perfume_id, bottle_size_id, price_toman)
   SELECT p.id, b.id, round((200000 + (p.idx * 7919) % 1000000) * b.size_ml / 50.0, -3)::bigint
   FROM (SELECT id, row_number() OVER (ORDER BY slug::text COLLATE "C"), CAST(substring(slug from 6) AS int) AS idx FROM perfumes) p CROSS JOIN bottle_sizes b`);
await run("temp perfume and size maps", `CREATE TEMP TABLE seed_perfumes AS SELECT CAST(substring(slug from 6) AS int) AS idx, id, brand_id FROM perfumes;
   CREATE UNIQUE INDEX ON seed_perfumes (idx);
   CREATE TEMP TABLE seed_sizes AS SELECT row_number() OVER (ORDER BY size_ml) AS idx, id, size_ml FROM bottle_sizes;
   CREATE UNIQUE INDEX ON seed_sizes (idx)`);

await run(
  "users",
  `INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name, created_at, updated_at)
   SELECT '+989' || lpad(i::text, 9, '0'), t, 'Perf', 'User ' || i, t, t
   FROM (SELECT i, ${start} + ((i - 1)::float / ${USERS}) * ${span} AS t FROM generate_series(1, ${USERS}) i) s`,
);
await run("temp user map", "CREATE TEMP TABLE seed_users AS SELECT row_number() OVER (ORDER BY phone_e164) AS idx, id FROM users; CREATE UNIQUE INDEX ON seed_users (idx)");

// One row per order, then its lines; the order totals are summed from the lines so they satisfy the table's checks.
await run(
  "plan orders",
  `CREATE TEMP TABLE seed_orders AS
   SELECT n, ${start} + ((n - 1)::float / ${TOTAL_ORDERS}) * ${span} AS created_at, (n % 4 <> 0) AS paid_flow,
     random() AS r_state, random() AS r_user, random() AS r_lines, random() AS r_flags, random() AS r_province, random() AS r_attempt,
     (n - 1)::float / ${TOTAL_ORDERS} AS progress
   FROM generate_series(1, ${TOTAL_ORDERS}) n`,
);
await run(
  "plan order lines",
  `CREATE TEMP TABLE seed_lines AS
   SELECT DISTINCT ON (n, perfume_idx, size_idx) n, perfume_idx, size_idx, quantity,
     round((200000 + (perfume_idx * 7919) % 1000000) * z.size_ml / 50.0, -3)::bigint AS unit_price
   FROM (
     SELECT o.n, 1 + floor(${PUBLISHED} * power(random(), 2.2))::int AS perfume_idx, 1 + floor(5 * power(random(), 1.5))::int AS size_idx, 1 + (random() > 0.85)::int AS quantity
     FROM seed_orders o CROSS JOIN LATERAL generate_series(1, 1 + (o.r_lines > 0.5)::int + (o.r_lines > 0.85)::int) l
   ) picked JOIN seed_sizes z ON z.idx = picked.size_idx`,
);
await run(
  "plan order totals",
  `CREATE TEMP TABLE seed_totals AS
   SELECT o.n, sum(l.unit_price * l.quantity)::bigint AS merch,
     (o.paid_flow AND o.r_flags < 0.12) AS has_code, (o.r_flags > 0.9) AS gift,
     CASE WHEN o.paid_flow THEN
       CASE WHEN o.r_state < 0.04 THEN 'refunded' WHEN o.r_state < 0.06 THEN 'cancelled'
            WHEN o.created_at > now() - interval '1 day' THEN 'paid'
            WHEN o.created_at > now() - interval '3 days' THEN CASE WHEN o.r_flags < 0.5 THEN 'processing' ELSE 'shipped' END
            WHEN o.created_at > now() - interval '10 days' THEN CASE WHEN o.r_flags < 0.5 THEN 'shipped' ELSE 'delivered' END
            ELSE 'delivered' END
     ELSE CASE WHEN o.created_at > now() - interval '30 minutes' THEN 'pending_payment' WHEN o.r_state < 0.8 THEN 'expired' ELSE 'cancelled' END END::order_state AS state
   FROM seed_orders o JOIN seed_lines l USING (n) GROUP BY o.n, o.paid_flow, o.r_flags, o.r_state, o.created_at;
   CREATE UNIQUE INDEX ON seed_totals (n)`,
);

await run(
  "discount codes",
  `INSERT INTO discount_codes (code, percentage, starts_at, ends_at, enabled, created_at)
   SELECT 'PERF' || i, 10 + (i % 4) * 5, ${start}, now() + interval '1 year', true, ${start} FROM generate_series(1, 40) i`,
);
await run(
  "orders",
  `INSERT INTO orders (order_number, user_id, state, checkout_locale, purchaser_given_name, purchaser_family_name, purchaser_phone_snapshot, delivery_province, delivery_city,
       delivery_postal_code, delivery_address_text, recipient_phone, merchandise_subtotal_toman, list_subtotal_toman, discount_code, discount_percentage, discount_qualifying_subtotal_toman,
       discount_toman, delivery_base_fee_toman, free_delivery_threshold_toman, qualifying_subtotal_toman, free_delivery_applied, delivery_charge_toman, gift_wrap_selected,
       gift_wrap_fee_toman, payable_total_toman, paid_at, created_at, updated_at)
   OVERRIDING SYSTEM VALUE
   SELECT o.n, u.id, t.state, CASE WHEN o.r_user < 0.1 THEN 'en' ELSE 'fa' END::locale, 'Perf', 'Buyer', '+989120000000',
     CASE WHEN o.r_province < 0.4 THEN 'tehran' ELSE (ARRAY['${PROVINCES.join("','")}'])[1 + floor(o.r_province * 31)::int % 31] END,
     'City', '1234567890', 'street', '+989120000001', t.merch, t.merch,
     CASE WHEN t.has_code THEN 'PERF' || (1 + o.n % 40) END, CASE WHEN t.has_code THEN 10 + (o.n % 40 % 4) * 5 END, CASE WHEN t.has_code THEN t.merch END,
     CASE WHEN t.has_code THEN floor(t.merch * (10 + (o.n % 40 % 4) * 5) / 100.0)::bigint ELSE 0 END,
     80000, 3000000, t.merch, t.merch >= 3000000, CASE WHEN t.merch >= 3000000 THEN 0 ELSE 80000 END, t.gift, CASE WHEN t.gift THEN 50000 ELSE 0 END,
     t.merch - CASE WHEN t.has_code THEN floor(t.merch * (10 + (o.n % 40 % 4) * 5) / 100.0)::bigint ELSE 0 END
       + CASE WHEN t.merch >= 3000000 THEN 0 ELSE 80000 END + CASE WHEN t.gift THEN 50000 ELSE 0 END,
     CASE WHEN o.paid_flow THEN o.created_at + interval '5 minutes' END, o.created_at, o.created_at
   FROM seed_orders o JOIN seed_totals t USING (n)
   JOIN seed_users u ON u.idx = 1 + floor(${USERS} * o.progress * o.r_user)::int`,
);
await run("order sequence", "SELECT setval(pg_get_serial_sequence('orders', 'order_number'), (SELECT max(order_number) FROM orders))");
await run(
  "order items",
  `INSERT INTO order_items (order_id, perfume_id, bottle_size_id, perfume_slug, perfume_name_fa, perfume_name_en, size_ml, unit_price_toman, list_unit_price_toman, quantity, line_subtotal_toman, image_media_object_id, image_object_key)
   SELECT o.id, p.id, z.id, 'perf-' || l.perfume_idx, 'ع', 'Perf perfume ' || l.perfume_idx, z.size_ml, l.unit_price, l.unit_price, l.quantity, l.unit_price * l.quantity,
     (SELECT id FROM media_objects LIMIT 1), 'perf/seed.webp'
   FROM seed_lines l JOIN orders o ON o.order_number = l.n JOIN seed_perfumes p ON p.idx = l.perfume_idx JOIN seed_sizes z ON z.idx = l.size_idx`,
);

const admins = "(SELECT id FROM users ORDER BY created_at LIMIT 1)";
await run(
  "order state history",
  `INSERT INTO order_state_history (order_id, from_state, to_state, actor_type, actor_user_id, created_at)
   SELECT o.id, h.from_state::order_state, h.to_state::order_state, h.actor::actor_type, CASE h.actor WHEN 'admin' THEN ${admins} WHEN 'user' THEN o.user_id END, h.at
   FROM orders o JOIN seed_orders s ON s.n = o.order_number
   CROSS JOIN LATERAL (VALUES
     (NULL, 'pending_payment', 'user', o.created_at, true),
     ('pending_payment', 'paid', 'system', o.paid_at, o.paid_at IS NOT NULL),
     ('paid', 'processing', 'admin', o.paid_at + interval '1 hour', o.state IN ('processing','shipped','delivered')),
     ('processing', 'shipped', 'admin', o.paid_at + interval '1 day', o.state IN ('shipped','delivered')),
     ('shipped', 'delivered', 'admin', o.paid_at + interval '4 days', o.state = 'delivered'),
     ('paid', 'cancelled', 'admin', o.paid_at + interval '2 hours', o.paid_at IS NOT NULL AND o.state IN ('cancelled','refunded')),
     ('cancelled', 'refunded', 'admin', o.paid_at + interval '3 hours', o.state = 'refunded'),
     ('pending_payment', 'expired', 'system', o.created_at + interval '15 minutes', o.state = 'expired'),
     ('pending_payment', 'cancelled', 'user', o.created_at + interval '7 minutes', o.paid_at IS NULL AND o.state = 'cancelled')
   ) AS h(from_state, to_state, actor, at, applies)
   WHERE h.applies`,
);

await run(
  "payment intents",
  `INSERT INTO payment_intents (kind, user_id, order_id, amount_toman, status, deadline_at, redirect_count, locale, created_at, updated_at)
   SELECT 'order', o.user_id, o.id,  o.payable_total_toman,
     CASE WHEN o.paid_at IS NOT NULL THEN 'settled' WHEN o.state = 'expired' THEN 'expired' WHEN o.state = 'cancelled' THEN 'cancelled' ELSE 'open' END::payment_intent_status,
     o.created_at + interval '25 minutes', CASE WHEN o.state = 'pending_payment' THEN 1 WHEN s.paid_flow AND s.r_attempt < 0.15 THEN 2 ELSE 1 END, o.checkout_locale, o.created_at, o.updated_at
   FROM orders o JOIN seed_orders s ON s.n = o.order_number`,
);
await run(
  "payment attempts",
  `INSERT INTO payment_attempts (intent_id, provider, sequence, idempotency_key, status, is_current, authority, provider_reference, amount_toman, redirected_at, callback_received_at, verified_at, created_at, updated_at)
   SELECT i.id, 'zarinpal', a.seq, 'perf-' || s.n || '-' || a.seq, a.status::payment_attempt_status, a.is_current, 'A' || s.n || '-' || a.seq,
     CASE WHEN a.status = 'succeeded' THEN 'R' || s.n END, i.amount_toman, o.created_at + interval '30 seconds' * a.seq,
     CASE WHEN a.status IN ('succeeded','failed') THEN o.created_at + interval '4 minutes' END, CASE WHEN a.status = 'succeeded' THEN o.paid_at END, o.created_at, o.created_at
   FROM payment_intents i JOIN orders o ON o.id = i.order_id JOIN seed_orders s ON s.n = o.order_number
   CROSS JOIN LATERAL (VALUES
     (1, CASE WHEN s.paid_flow THEN (CASE WHEN s.r_attempt < 0.15 THEN 'failed' ELSE 'succeeded' END) WHEN o.state = 'expired' THEN 'expired' WHEN o.state = 'cancelled' THEN 'cancelled' ELSE 'redirected' END,
        NOT (s.paid_flow AND s.r_attempt < 0.15), true),
     (2, 'succeeded', true, s.paid_flow AND s.r_attempt < 0.15)
   ) AS a(seq, status, is_current, applies)
   WHERE a.applies`,
);
await run(
  "reconciliation cases",
  `WITH picked AS (
     SELECT a.id AS attempt_id, a.intent_id, a.amount_toman FROM payment_attempts a JOIN payment_intents i ON i.id = a.intent_id
     WHERE a.status = 'expired' ORDER BY a.created_at DESC LIMIT 400
   ), marked AS (UPDATE payment_attempts SET status = 'unknown' WHERE id IN (SELECT attempt_id FROM picked))
   INSERT INTO payment_reconciliation_cases (payment_intent_id, payment_attempt_id, intent_kind, expected_amount_toman, reason, status, opened_at)
   SELECT intent_id, attempt_id, 'order', amount_toman, 'unknown', 'open', now() - interval '2 days' FROM picked`,
);

await run(
  "cancellation requests",
  `INSERT INTO order_cancellation_requests (order_id, requested_by, reason, status, decided_by, decided_at, rejection_reason, created_at)
   SELECT o.id, o.user_id, 'changed_mind', st.status::cancellation_request_status, CASE WHEN st.status <> 'pending' THEN ${admins} END,
     CASE WHEN st.status <> 'pending' THEN o.paid_at + interval '90 minutes' END, CASE WHEN st.status = 'rejected' THEN 'Already packed' END, o.paid_at + interval '1 hour'
   FROM orders o CROSS JOIN LATERAL (SELECT CASE WHEN o.state = 'paid' THEN 'pending' WHEN o.state = 'delivered' THEN 'rejected' ELSE 'approved' END AS status) st
   WHERE (o.state IN ('cancelled','refunded') AND o.paid_at IS NOT NULL) OR (o.state = 'paid') OR (o.state = 'delivered' AND o.order_number % 150 = 0)`,
);
await run(
  "refunds",
  `WITH destination AS (INSERT INTO refund_destinations (user_id, kind, envelope) VALUES (${admins}, 'iban', '\\x70657266'::bytea) RETURNING id)
   INSERT INTO order_refunds (order_id, amount_toman, method, refund_destination_id, approved_by, approved_at, completed_by, completed_at, external_reference, transferred_on)
   SELECT o.id, o.payable_total_toman, 'bank_transfer', (SELECT id FROM destination), ${admins}, o.paid_at + interval '2 hours', ${admins}, o.paid_at + interval '3 hours', 'BANK-' || o.order_number,
     (o.paid_at + interval '3 hours')::date
   FROM orders o WHERE o.state = 'refunded'`,
);

await run(
  "discount reservations",
  `INSERT INTO discount_reservations (discount_code_id, user_id, order_id, status, created_at, resolved_at)
   SELECT DISTINCT ON (c.id, o.user_id) c.id, o.user_id, o.id, 'consumed', o.created_at, o.paid_at
   FROM orders o JOIN discount_codes c ON c.code = o.discount_code WHERE o.discount_code IS NOT NULL AND o.paid_at IS NOT NULL ORDER BY c.id, o.user_id, o.created_at`,
);
await run("discount used counts", "UPDATE discount_codes c SET used_count = (SELECT count(*) FROM discount_reservations r WHERE r.discount_code_id = c.id)");
await run(
  "promotion",
  `INSERT INTO promotions (title_fa, title_en, percentage, starts_at, ends_at, enabled) VALUES ('پروموشن', 'Perf promotion', 15, now() - interval '30 days', now() + interval '30 days', true)`,
);

await run(
  "reviews",
  `INSERT INTO reviews (user_id, perfume_id, ranking, body, status, moderation_reason, verified_at, created_at, updated_at)
   SELECT u.id, p.id, 1 + (k % 5), 'Perf review', st.status::review_status, CASE WHEN st.status = 'hidden' THEN 'Perf reason' END, CASE WHEN st.status = 'verified' THEN t END, t, t
   FROM generate_series(1, 60000) k
   CROSS JOIN LATERAL (SELECT ${start} + (k::float / 60000) * ${span} AS t, (ARRAY['verified','verified','verified','verified','verified','verified','verified','pending','hidden','hidden'])[1 + k % 10] AS status) st
   JOIN seed_users u ON u.idx = k JOIN seed_perfumes p ON p.idx = 1 + (k * 37) % ${PUBLISHED}`,
);
await run(
  "favorites",
  `INSERT INTO favorites (user_id, perfume_id, created_at)
   SELECT u.id, p.id, ${start} + (n::float / 400000) * ${span}
   FROM generate_series(0, 399999) n JOIN seed_users u ON u.idx = 1 + n % ${USERS}
   JOIN seed_perfumes p ON p.idx = 1 + ((n % ${USERS}) * 13 + (n / ${USERS}) * 671) % ${PUBLISHED}`,
);
await run("wallet accounts", `INSERT INTO wallet_accounts (user_id, posted_balance_toman, held_total_toman, created_at) SELECT id, 1000000, 0, now() - interval '200 days' FROM seed_users WHERE idx <= 30000`);
await run(
  "wallet top-up intents",
  `INSERT INTO payment_intents (kind, user_id, order_id, amount_toman, status, deadline_at, redirect_count, locale, created_at, updated_at)
   SELECT 'wallet_topup', u.id, NULL, 500000, 'settled', ${start} + (k::float / 30000) * ${span} + interval '25 minutes', 1, 'fa', ${start} + (k::float / 30000) * ${span}, ${start} + (k::float / 30000) * ${span}
   FROM generate_series(1, 30000) k JOIN seed_users u ON u.idx = k`,
);
await run(
  "wallet ledger",
  `INSERT INTO wallet_ledger_entries (wallet_account_id, type, amount_toman, balance_after_toman, payment_intent_id, idempotency_key, created_at)
   SELECT w.id, 'topup_credit', 500000, 1000000, i.id, 'perf-topup-' || i.id, i.created_at
   FROM payment_intents i JOIN wallet_accounts w ON w.user_id = i.user_id WHERE i.kind = 'wallet_topup'`,
);
await run(
  "wallet order debits",
  `INSERT INTO wallet_ledger_entries (wallet_account_id, type, amount_toman, balance_after_toman, order_id, idempotency_key, created_at)
   SELECT w.id, 'order_debit', -least(o.payable_total_toman, 500000), 1000000, o.id, 'perf-debit-' || o.id, o.paid_at
   FROM orders o JOIN wallet_accounts w ON w.user_id = o.user_id WHERE o.paid_at IS NOT NULL`,
);

await client.query("SET session_replication_role = DEFAULT");
for (const table of ["users", "orders", "order_items", "order_state_history", "payment_intents", "payment_attempts", "perfumes", "reviews", "favorites", "wallet_ledger_entries", "order_refunds", "order_cancellation_requests"]) {
  await client.query(`VACUUM ANALYZE ${table}`);
}
log("vacuum analyze done");

const counts = await client.query(`SELECT
  (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM perfumes) AS perfumes, (SELECT count(*) FROM orders) AS orders,
  (SELECT count(*) FROM orders WHERE paid_at IS NOT NULL) AS paid_orders, (SELECT count(*) FROM order_items) AS items,
  (SELECT round(count(*) FILTER (WHERE paid_at IS NOT NULL)::numeric / ${DAYS}, 1) FROM orders) AS paid_per_day,
  (SELECT count(*) FROM order_state_history) AS history`);
console.log(counts.rows[0]);
client.release();
await pool.end();
