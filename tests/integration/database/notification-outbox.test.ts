// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as schema from "../../../server/database/schema";
import { claimDue, processDue, purgeExpiredPayloads } from "../../../server/notifications/outbox";
import { resolveSmsProvider, type SmsProvider } from "../../../server/notifications/providers";

const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const suite = adminUrl ? describe : describe.skip;
const DB_NAME = `perfume_outbox_test_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
let admin: pg.Client;
let pool: pg.Pool;
let db: ReturnType<typeof drizzle<typeof schema>>;

const urlFor = (database: string) => {
  const url = new URL(adminUrl!);
  url.pathname = `/${database}`;
  return url.toString();
};
let seq = 0;
async function enqueue(extra: Record<string, unknown> = {}) {
  seq += 1;
  const row = {
    dedupe_key: `k-${seq}`, channel: "sms", event_key: "order_paid", locale: "fa", recipient: "+989123456789",
    tokens: ["100001"], source_entity_type: "order", source_entity_id: `o-${seq}`, ...extra,
  };
  const result = await pool.query(
    `INSERT INTO notification_outbox (dedupe_key, channel, event_key, locale, recipient, tokens, source_entity_type, source_entity_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [row.dedupe_key, row.channel, row.event_key, row.locale, row.recipient, row.tokens, row.source_entity_type, row.source_entity_id],
  );
  return result.rows[0].id as string;
}
const rowOf = async (id: string) => (await pool.query("SELECT * FROM notification_outbox WHERE id = $1", [id])).rows[0];
const deps = (sms: SmsProvider, workerId = "w1") => ({ db, sms, channels: [], workerId, sendTimeoutMs: 300 });
const ok: SmsProvider = { send: async () => ({ ok: true }) };

suite("notification outbox worker", () => {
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
    await pool.query("DELETE FROM notification_outbox");
  });

  it("delivers a queued SMS and records delivery", async () => {
    const id = await enqueue();
    expect(await processDue(deps(ok))).toMatchObject({ claimed: 1, delivered: 1 });
    expect(await rowOf(id)).toMatchObject({ status: "delivered", attempt_count: 1, leased_until: null });
  });

  it("retries transient failures with backoff and keeps only a failure category", async () => {
    const id = await enqueue();
    const flaky: SmsProvider = { send: async () => { throw new Error("secret recipient +989123456789 leaked"); } };
    expect(await processDue(deps(flaky))).toMatchObject({ retry: 1 });
    const row = await rowOf(id);
    expect(row).toMatchObject({ status: "queued", attempt_count: 1, last_failure_category: "provider_error" });
    expect(new Date(row.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 30_000);
    expect(await processDue(deps(ok))).toMatchObject({ claimed: 0 });
  });

  it("times out a hung provider as a transient failure", async () => {
    const id = await enqueue();
    await processDue(deps({ send: () => new Promise(() => {}) }));
    expect(await rowOf(id)).toMatchObject({ status: "queued", last_failure_category: "timeout" });
  });

  it("fails terminally after the fifth failed attempt", async () => {
    const id = await enqueue();
    const failing: SmsProvider = { send: async () => ({ ok: false, permanent: false, category: "provider_5xx" }) };
    for (let i = 0; i < 5; i += 1) {
      await pool.query("UPDATE notification_outbox SET next_attempt_at = now() WHERE id = $1", [id]);
      await processDue(deps(failing));
    }
    expect(await rowOf(id)).toMatchObject({ status: "failed", attempt_count: 5, last_failure_category: "provider_5xx" });
    expect((await rowOf(id)).terminal_failed_at).not.toBeNull();
    expect(await processDue(deps(ok))).toMatchObject({ claimed: 0 });
  });

  it("fails immediately on a permanent failure such as an unconfigured channel", async () => {
    const id = await enqueue();
    const disabled = resolveSmsProvider("disabled", "local", () => {});
    expect(await processDue(deps(disabled))).toMatchObject({ failed: 1 });
    expect(await rowOf(id)).toMatchObject({ status: "failed", last_failure_category: "channel_not_configured" });
  });

  it("never lets two workers claim the same row, and reclaims rows from a crashed worker", async () => {
    for (let i = 0; i < 10; i += 1) await enqueue();
    const [a, b] = await Promise.all([claimDue(db, "wa", 10), claimDue(db, "wb", 10)]);
    expect(a.length + b.length).toBe(10);
    expect(new Set([...a, ...b].map((r) => r.id)).size).toBe(10);
    expect(await claimDue(db, "wc", 10)).toHaveLength(0);
    await pool.query("UPDATE notification_outbox SET leased_until = now() - interval '1 second'");
    expect(await claimDue(db, "wc", 10)).toHaveLength(10);
  });

  it("purges payload and destination only after the retention windows, keeping idempotency metadata", async () => {
    const fresh = await enqueue();
    const oldDelivered = await enqueue();
    const oldFailed = await enqueue();
    const midFailed = await enqueue();
    await pool.query("UPDATE notification_outbox SET status='delivered', delivered_at = now() WHERE id = $1", [fresh]);
    await pool.query("UPDATE notification_outbox SET status='delivered', delivered_at = now() - interval '91 days' WHERE id = $1", [oldDelivered]);
    await pool.query("UPDATE notification_outbox SET status='failed', terminal_failed_at = now() - interval '181 days' WHERE id = $1", [oldFailed]);
    await pool.query("UPDATE notification_outbox SET status='failed', terminal_failed_at = now() - interval '100 days' WHERE id = $1", [midFailed]);
    expect(await purgeExpiredPayloads(db)).toBe(2);
    expect(await purgeExpiredPayloads(db)).toBe(0);
    expect(await rowOf(fresh)).toMatchObject({ recipient: "+989123456789" });
    expect(await rowOf(midFailed)).toMatchObject({ recipient: "+989123456789" });
    const purged = await rowOf(oldDelivered);
    expect(purged).toMatchObject({ recipient: null, tokens: null });
    expect(purged.payload_purged_at).not.toBeNull();
    expect(purged.dedupe_key).toBeTruthy();
  });

  it("purges a skipped admin-channel row 90 days after it was skipped, like a delivered one, and never touches in-system notifications", async () => {
    const freshSkipped = await enqueue();
    const oldSkipped = await enqueue();
    await pool.query("INSERT INTO permissions (key) VALUES ('moderate-reviews') ON CONFLICT DO NOTHING");
    const notification = (
      await pool.query(
        "INSERT INTO notifications (type, required_permission, source_entity_type, source_entity_id, tokens, dedupe_key, created_at) VALUES ('review.awaiting_moderation','moderate-reviews','review','r1','{A,B}','attention:review:r1', now() - interval '400 days') RETURNING id",
      )
    ).rows[0].id as string;
    await pool.query("UPDATE notification_outbox SET status='skipped', skipped_at = now() - interval '10 days', last_failure_category='channel_unavailable' WHERE id = $1", [freshSkipped]);
    await pool.query("UPDATE notification_outbox SET status='skipped', skipped_at = now() - interval '91 days', last_failure_category='preference_off' WHERE id = $1", [oldSkipped]);
    expect(await purgeExpiredPayloads(db)).toBe(1);
    expect(await rowOf(freshSkipped)).toMatchObject({ recipient: "+989123456789", payload_purged_at: null });
    expect(await rowOf(oldSkipped)).toMatchObject({ recipient: null, tokens: null, status: "skipped", last_failure_category: "preference_off" });
    const kept = (await pool.query("SELECT tokens, resolved_at FROM notifications WHERE id = $1", [notification])).rows[0];
    expect(kept.tokens).toEqual(["A", "B"]);
    await pool.query("DELETE FROM notifications WHERE id = $1", [notification]);
  });

  it("requires skipped_at exactly when the row is skipped", async () => {
    const id = await enqueue();
    await expect(pool.query("UPDATE notification_outbox SET status='skipped' WHERE id = $1", [id])).rejects.toMatchObject({ constraint: "notification_outbox_status_timestamps" });
    await expect(pool.query("UPDATE notification_outbox SET skipped_at = now() WHERE id = $1", [id])).rejects.toMatchObject({ constraint: "notification_outbox_status_timestamps" });
    await pool.query("UPDATE notification_outbox SET status='skipped', skipped_at = now() WHERE id = $1", [id]);
    expect(await rowOf(id)).toMatchObject({ status: "skipped" });
  });

  it("is never claimed for delivery once skipped", async () => {
    const id = await enqueue();
    await pool.query("UPDATE notification_outbox SET status='skipped', skipped_at = now() WHERE id = $1", [id]);
    expect(await processDue(deps(ok))).toMatchObject({ claimed: 0 });
  });
});

describe("resolveSmsProvider", () => {
  it("rejects disabled and mock adapters in production", () => {
    expect(() => resolveSmsProvider("mock", "production", () => {})).toThrow(/production/);
    expect(() => resolveSmsProvider("disabled", "production", () => {})).toThrow(/production/);
    expect(() => resolveSmsProvider(undefined, "production", () => {})).toThrow(/production/);
  });
  it("allows mock locally and rejects unknown vendors", () => {
    expect(resolveSmsProvider("mock", "local", () => {})).toBeDefined();
    expect(() => resolveSmsProvider("acme", "local", () => {})).toThrow(/Unknown/);
  });
});
