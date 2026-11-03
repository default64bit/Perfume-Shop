// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as schema from "../../../server/database/schema";
import type { SmsMessage, SmsProvider } from "../../../server/notifications/providers";
import { requestOtp, type AuthServiceDeps } from "../../../server/services/auth.service";
import { purgeOtpSendEvents } from "../../../server/services/otp-send-events-retention.service";
import { otpRequestSchema } from "../../../shared/schemas/auth";

// Real-PostgreSQL contract for `otp/request`. Needs TEST_DATABASE_ADMIN_URL (a disposable superuser
// URL) and is skipped without it, like the other database suites.
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const suite = adminUrl ? describe : describe.skip;
const DB_NAME = `perfume_otp_test_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
let admin: pg.Client;
let pool: pg.Pool;
let db: ReturnType<typeof drizzle<typeof schema>>;

const urlFor = (database: string) => {
  const url = new URL(adminUrl!);
  url.pathname = `/${database}`;
  return url.toString();
};

const PHONE = "+989120000000";
const IP = "ip-hash-a";
let clock: Date;
let randoms: number[];
let sent: SmsMessage[];
let smsBehavior: "ok" | "fail" | "throw";

const sms: SmsProvider = {
  send: async (message) => {
    if (smsBehavior === "throw") throw new Error("provider exploded");
    if (smsBehavior === "fail") return { ok: false, permanent: false, category: "provider_error" };
    sent.push(message);
    return { ok: true };
  },
};

const deps = (overrides: Partial<AuthServiceDeps> = {}): AuthServiceDeps => ({
  db,
  sms,
  now: () => clock,
  randomInt: () => randoms.shift() ?? 4242,
  exposeTestCode: false,
  ...overrides,
});
const advance = (seconds: number) => {
  clock = new Date(clock.getTime() + seconds * 1000);
};
const request = (overrides: Partial<Parameters<typeof requestOtp>[0]> = {}, d = deps()) =>
  requestOtp({ phone: PHONE, locale: "fa", ipHash: IP, ...overrides }, d);
const count = async (table: string) => Number((await pool.query(`SELECT count(*) FROM ${table}`)).rows[0].count);
const challengeRows = async (phone = PHONE) =>
  (await pool.query("SELECT * FROM otp_challenges WHERE phone_e164 = $1 ORDER BY issued_at", [phone])).rows;
const failure = async (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: { statusCode: number; data: { code: string; retryAfter?: number } }) => error,
  );

suite("POST otp/request service", () => {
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
    await pool.query("DELETE FROM otp_send_events");
    await pool.query("DELETE FROM otp_challenges");
    await pool.query("DELETE FROM users");
    await pool.query("DELETE FROM notification_outbox");
    clock = new Date("2026-10-18T12:00:00.000Z");
    randoms = [];
    sent = [];
    smsBehavior = "ok";
  });

  it("issues a five-digit code, sends it, records the send and answers with the countdowns", async () => {
    randoms = [1234];
    const response = await request();
    expect(response).toEqual({ phone: PHONE, expiresIn: 120, resendIn: 30 });
    expect(sent).toEqual([{ eventKey: "otp", locale: "fa", recipient: PHONE, tokens: ["01234"] }]);
    const [row] = await challengeRows();
    expect(row.code).toBe("01234");
    expect(row.purpose).toBe("login");
    expect(await count("otp_send_events")).toBe(1);
  });

  it("preserves a leading zero end to end", async () => {
    randoms = [7];
    const response = await request({}, deps({ exposeTestCode: true }));
    expect(response.testCode).toBe("00007");
    expect(sent[0]!.tokens).toEqual(["00007"]);
  });

  it("re-sends the same code inside the window without extending it", async () => {
    randoms = [4321];
    await request();
    advance(40);
    randoms = [9999];
    const again = await request();
    expect(again).toEqual({ phone: PHONE, expiresIn: 80, resendIn: 30 });
    expect(sent.map((m) => m.tokens[0])).toEqual(["04321", "04321"]);
    expect(await challengeRows()).toHaveLength(1);
    expect(await count("otp_send_events")).toBe(2);
  });

  it("sends nothing when asked again within 30 seconds of the last send", async () => {
    await request();
    advance(29);
    const error = await failure(request());
    expect(error).toMatchObject({ statusCode: 429, data: { code: "otp_resend_too_soon", retryAfter: 1 } });
    expect(sent).toHaveLength(1);
    expect(await count("otp_send_events")).toBe(1);
    advance(1);
    await expect(request()).resolves.toMatchObject({ resendIn: 30 });
    expect(sent).toHaveLength(2);
  });

  it("measures the interval from the last send, not the challenge, so it survives invalidation", async () => {
    await request();
    advance(125);
    await request();
    advance(10);
    expect(await failure(request())).toMatchObject({ data: { code: "otp_resend_too_soon" } });
  });

  it("replaces an expired challenge with a fresh code and clears the old one", async () => {
    randoms = [1111, 2222];
    await request();
    advance(130);
    const response = await request();
    expect(response.expiresIn).toBe(120);
    const rows = await challengeRows();
    expect(rows).toHaveLength(2);
    expect(rows[0].code).toBeNull();
    expect(rows[0].invalidated_at).not.toBeNull();
    expect(rows[1].code).toBe("02222");
    expect(sent.map((m) => m.tokens[0])).toEqual(["01111", "02222"]);
  });

  it("enforces 5 sends per phone per rolling hour, then lifts as the window slides", async () => {
    for (let i = 0; i < 5; i += 1) {
      await request({ ipHash: `ip-${i}` });
      advance(31);
    }
    const error = await failure(request({ ipHash: "ip-x" }));
    expect(error).toMatchObject({ statusCode: 429, data: { code: "otp_rate_limited" } });
    // the oldest of the five was sent 155 s ago; it leaves the hour in 3600 - 155 s
    expect(error!.data.retryAfter).toBe(3600 - 155);
    expect(sent).toHaveLength(5);
    expect(await count("otp_send_events")).toBe(5);

    advance(3600 - 155);
    await expect(request({ ipHash: "ip-y" })).resolves.toMatchObject({ phone: PHONE });
    expect(sent).toHaveLength(6);
  });

  it("enforces 10 sends per phone per rolling day", async () => {
    for (let i = 0; i < 10; i += 1) {
      await pool.query("INSERT INTO otp_send_events (phone_e164, ip_hash, sent_at) VALUES ($1,$2,$3)", [
        PHONE,
        `ip-${i}`,
        new Date(clock.getTime() - (4000 + i * 3000) * 1000),
      ]);
    }
    const error = await failure(request({ ipHash: "fresh" }));
    expect(error).toMatchObject({ statusCode: 429, data: { code: "otp_rate_limited" } });
    expect(error!.data.retryAfter).toBe(86_400 - (4000 + 9 * 3000));
    expect(sent).toHaveLength(0);
  });

  it("enforces 30 sends per IP per hour across different phones, without sending", async () => {
    for (let i = 0; i < 30; i += 1) {
      await pool.query("INSERT INTO otp_send_events (phone_e164, ip_hash, sent_at) VALUES ($1,$2,$3)", [
        `+98912${String(1000000 + i)}`,
        IP,
        new Date(clock.getTime() - (60 + i) * 1000),
      ]);
    }
    const error = await failure(request());
    expect(error).toMatchObject({ statusCode: 429, data: { code: "otp_rate_limited" } });
    expect(sent).toHaveLength(0);
    expect(await challengeRows()).toHaveLength(0);
    await expect(request({ ipHash: "another-ip" })).resolves.toMatchObject({ phone: PHONE });
  });

  it("enforces 100 sends per IP per rolling day", async () => {
    for (let i = 0; i < 100; i += 1) {
      await pool.query("INSERT INTO otp_send_events (phone_e164, ip_hash, sent_at) VALUES ($1,$2,$3)", [
        `+98913${String(1000000 + i)}`,
        IP,
        new Date(clock.getTime() - (4000 + i * 800) * 1000),
      ]);
    }
    expect(await failure(request())).toMatchObject({ data: { code: "otp_rate_limited" } });
  });

  describe("send event retention purge (24 hours)", () => {
    const DAY_MS = 86_400 * 1000;
    const purge = () => purgeOtpSendEvents({ db, now: () => clock });
    const insertSend = (sentAt: Date, phone = PHONE) =>
      pool.query("INSERT INTO otp_send_events (phone_e164, ip_hash, sent_at) VALUES ($1,$2,$3)", [phone, IP, sentAt]);
    const sentAts = async () =>
      (await pool.query("SELECT sent_at FROM otp_send_events ORDER BY sent_at")).rows.map((row) => (row.sent_at as Date).getTime());

    it("deletes sends older than 24 hours and keeps one exactly 24 hours old and newer ones", async () => {
      const outside = clock.getTime() - DAY_MS - 1;
      const boundary = clock.getTime() - DAY_MS;
      const inside = clock.getTime() - 60_000;
      for (const at of [outside, boundary, inside]) await insertSend(new Date(at));
      expect(await purge()).toBe(1);
      expect(await sentAts()).toEqual([boundary, inside]);
      expect(await purge()).toBe(0);
    });

    it("never lifts a rolling-day block early", async () => {
      await insertSend(new Date(clock.getTime() - DAY_MS - 60_000));
      for (let i = 0; i < 10; i += 1) await insertSend(new Date(clock.getTime() - (4000 + i * 3000) * 1000));
      const before = await failure(request({ ipHash: "fresh" }));
      expect(await purge()).toBe(1);
      const after = await failure(request({ ipHash: "fresh" }));
      expect(after).toMatchObject({ statusCode: 429, data: { code: "otp_rate_limited" } });
      expect(after!.data.retryAfter).toBe(before!.data.retryAfter);
      expect(sent).toHaveLength(0);
    });
  });

  it("answers registered, unregistered and disabled phones with identical shape and status", async () => {
    await pool.query("INSERT INTO users (phone_e164, status) VALUES ('+989121111111','active'), ('+989122222222','disabled')");
    const unregistered = await request({ phone: "+989123333333" });
    const registered = await request({ phone: "+989121111111" });
    const disabled = await request({ phone: "+989122222222" });
    expect(Object.keys(registered).sort()).toEqual(Object.keys(unregistered).sort());
    expect(Object.keys(disabled).sort()).toEqual(Object.keys(unregistered).sort());
    expect({ ...registered, phone: "" }).toEqual({ ...unregistered, phone: "" });
    expect({ ...disabled, phone: "" }).toEqual({ ...unregistered, phone: "" });
    // only the registered and unregistered phones received an SMS
    expect(sent.map((m) => m.recipient).sort()).toEqual(["+989121111111", "+989123333333"]);
    // yet the disabled phone has its challenge and a counted send event
    expect(await challengeRows("+989122222222")).toHaveLength(1);
    expect(Number((await pool.query("SELECT count(*) FROM otp_send_events WHERE phone_e164 = '+989122222222'")).rows[0].count)).toBe(1);
  });

  it("shares one challenge and rate-limit bucket across equivalent formats", async () => {
    const parse = (phone: string) => otpRequestSchema.parse({ phone, locale: "fa" }).phone;
    const a = parse("0912 000 0000");
    const b = parse("+989120000000");
    expect(a).toBe(b);
    await request({ phone: a });
    advance(31);
    await request({ phone: b });
    expect(await challengeRows()).toHaveLength(1);
    expect(await count("otp_send_events")).toBe(2);
  });

  it("returns 503 sms_unavailable on a provider failure, counts nothing and allows an immediate retry", async () => {
    for (const behavior of ["fail", "throw"] as const) {
      smsBehavior = behavior;
      const error = await failure(request());
      expect(error).toMatchObject({ statusCode: 503, data: { code: "sms_unavailable" } });
      expect(await count("otp_send_events")).toBe(0);
    }
    expect(await challengeRows()).toHaveLength(1);
    smsBehavior = "ok";
    await expect(request()).resolves.toMatchObject({ resendIn: 30 });
    expect(await count("otp_send_events")).toBe(1);
  });

  it("lets only one of two simultaneous requests for a phone send", async () => {
    const results = await Promise.allSettled([request(), request()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(sent).toHaveLength(1);
    expect(await count("otp_send_events")).toBe(1);
  });

  it("keeps the code only in the active challenge: never in the outbox or send events", async () => {
    randoms = [5555];
    await request();
    expect(await count("notification_outbox")).toBe(0);
    const events = await pool.query("SELECT * FROM otp_send_events");
    expect(JSON.stringify(events.rows)).not.toContain("05555");
  });

  it("omits testCode unless the startup boolean is set", async () => {
    const plain = await request();
    expect("testCode" in plain).toBe(false);
    advance(31);
    const exposed = await request({}, deps({ exposeTestCode: true }));
    expect(exposed.testCode).toMatch(/^\d{5}$/);
  });
});
