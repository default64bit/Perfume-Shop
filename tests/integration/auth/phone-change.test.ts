// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as schema from "../../../server/database/schema";
import type { SmsMessage, SmsProvider } from "../../../server/notifications/providers";
import { requestOtp } from "../../../server/services/auth.service";
import { requestPhoneChange, verifyPhoneChange, type PhoneChangeDeps } from "../../../server/services/phone-change.service";

// Real-PostgreSQL contract for the phone-change service (profile spec "Edit profile identity"). Needs
// TEST_DATABASE_ADMIN_URL (a disposable superuser URL) and is skipped without it, like the other
// database suites. Every test creates its own users: audit rows are append-only, so users are kept.
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const suite = adminUrl ? describe : describe.skip;
const DB_NAME = `perfume_phone_change_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
let admin: pg.Client;
let pool: pg.Pool;
let db: ReturnType<typeof drizzle<typeof schema>>;
const urlFor = (database: string) => {
  const url = new URL(adminUrl!);
  url.pathname = `/${database}`;
  return url.toString();
};

const IP = "ip-hash-a";
let clock: Date;
let randoms: number[];
let sent: SmsMessage[];
let smsBehavior: "ok" | "fail";
let phoneCounter = 0;
const nextPhone = () => `+98912${String(1_000_000 + ++phoneCounter).slice(1).padStart(7, "0")}`;

const sms: SmsProvider = {
  send: async (message) => {
    if (smsBehavior === "fail") return { ok: false, permanent: false, category: "provider_error" };
    sent.push(message);
    return { ok: true };
  },
};
const deps = (overrides: Partial<PhoneChangeDeps> = {}): PhoneChangeDeps => ({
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
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- ad-hoc SQL rows in assertions
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, any>[];
const count = async (sql: string, params: unknown[] = []) => Number((await q(sql, params))[0]!.count);
const failure = async (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: { statusCode: number; data: { code: string; retryAfter?: number; fieldErrors?: Record<string, string[]> } }) => error,
  );

interface Account {
  id: string;
  phone: string;
  sessionId: string;
}
async function makeUser(status: "active" | "disabled" = "active", phone = nextPhone()): Promise<Account> {
  const id = (await q("INSERT INTO users (phone_e164, phone_verified_at, status) VALUES ($1, now(), $2) RETURNING id", [phone, status]))[0]!.id as string;
  return { id, phone, sessionId: await makeSession(id) };
}
async function makeSession(userId: string): Promise<string> {
  return (
    await q(
      `INSERT INTO auth_sessions (user_id, token_hash, idle_expires_at, absolute_expires_at)
       VALUES ($1, $2, now() + interval '1 day', now() + interval '2 days') RETURNING id`,
      [userId, randomUUID()],
    )
  )[0]!.id as string;
}
const phoneOf = async (id: string) => (await q("SELECT phone_e164, phone_verified_at FROM users WHERE id = $1", [id]))[0]!;
const challengeRows = async (phone: string) => q("SELECT * FROM otp_challenges WHERE phone_e164 = $1 AND purpose = 'phone_change' ORDER BY issued_at", [phone]);
const sessionRows = async (userId: string) => q("SELECT id, revoked_at, revoked_reason FROM auth_sessions WHERE user_id = $1", [userId]);

const request = (account: Account, phone: string, d = deps(), ipHash = IP) => requestPhoneChange({ userId: account.id, phone, locale: "fa", ipHash }, d);
const verify = (account: Account, phone: string, code: string, d = deps()) => verifyPhoneChange({ userId: account.id, sessionId: account.sessionId, phone, code }, d);

suite("phone change service", () => {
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
    clock = new Date("2026-10-23T12:00:00.000Z");
    randoms = [];
    sent = [];
    smsBehavior = "ok";
  });

  describe("request", () => {
    it("issues a phone_change challenge bound to the user, sends the code to the new number only and records the send for the user", async () => {
      const user = await makeUser();
      const next = nextPhone();
      randoms = [1234];
      const response = await request(user, next);
      expect(response).toEqual({ phone: next, expiresIn: 120, resendIn: 30 });
      expect(sent).toEqual([{ eventKey: "otp", locale: "fa", recipient: next, tokens: ["01234"] }]);
      const [challenge] = await challengeRows(next);
      expect(challenge).toMatchObject({ purpose: "phone_change", user_id: user.id, code: "01234", attempt_count: 0 });
      expect(await count("SELECT count(*) FROM otp_challenges WHERE purpose = 'login'")).toBe(0);
      const events = await q("SELECT phone_e164, ip_hash, user_id FROM otp_send_events");
      expect(events).toEqual([{ phone_e164: next, ip_hash: IP, user_id: user.id }]);
    });

    it("exposes the test code only when asked to", async () => {
      const user = await makeUser();
      randoms = [7];
      expect((await request(user, nextPhone(), deps({ exposeTestCode: true }))).testCode).toBe("00007");
      expect((await request(user, nextPhone())).testCode).toBeUndefined();
    });

    it("rejects the account's current number at once, sending and recording nothing", async () => {
      const user = await makeUser();
      const error = await failure(request(user, user.phone));
      expect(error).toMatchObject({ statusCode: 400, data: { code: "validation_failed", fieldErrors: { phone: ["current_phone"] } } });
      expect(sent).toEqual([]);
      expect(await count("SELECT count(*) FROM otp_send_events")).toBe(0);
      expect(await count("SELECT count(*) FROM otp_challenges")).toBe(0);
    });

    it("answers identically for a registered, an unregistered and a disabled number, and counts all three sends", async () => {
      const user = await makeUser();
      const registered = (await makeUser()).phone;
      const disabled = (await makeUser("disabled")).phone;
      const unregistered = nextPhone();
      const responses = [];
      for (const phone of [registered, unregistered, disabled]) {
        responses.push(await request(user, phone));
        advance(31);
      }
      expect(responses.map((r) => Object.keys(r).sort())).toEqual([["expiresIn", "phone", "resendIn"], ["expiresIn", "phone", "resendIn"], ["expiresIn", "phone", "resendIn"]]);
      expect(responses.map((r) => [r.expiresIn, r.resendIn])).toEqual([[120, 30], [120, 30], [120, 30]]);
      // The disabled account receives nothing, like an undelivered SMS; the other two do.
      expect(sent.map((m) => m.recipient)).toEqual([registered, unregistered]);
      expect(await count("SELECT count(*) FROM otp_send_events WHERE user_id = $1", [user.id])).toBe(3);
      for (const phone of [registered, unregistered, disabled]) expect(await challengeRows(phone)).toHaveLength(1);
    });

    it("re-sends the same code inside the window without extending it", async () => {
      const user = await makeUser();
      const next = nextPhone();
      randoms = [4321];
      await request(user, next);
      advance(40);
      randoms = [9999];
      expect(await request(user, next)).toEqual({ phone: next, expiresIn: 80, resendIn: 30 });
      expect(sent.map((m) => m.tokens[0])).toEqual(["04321", "04321"]);
      expect(await challengeRows(next)).toHaveLength(1);
    });

    it("replaces another user's active challenge for the same number, invalidating its code", async () => {
      const first = await makeUser();
      const second = await makeUser();
      const next = nextPhone();
      randoms = [1111, 2222];
      await request(first, next);
      advance(31);
      await request(second, next);
      const rows = await challengeRows(next);
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({ user_id: first.id, code: null });
      expect(rows[0]!.invalidated_at).not.toBeNull();
      expect(rows[1]).toMatchObject({ user_id: second.id, code: "02222", invalidated_at: null });
      // The first user's code no longer works, and the replaced challenge cannot be probed either.
      expect(await failure(verify(first, next, "01111"))).toMatchObject({ statusCode: 422, data: { code: "otp_expired" } });
    });

    it("keeps one live code per user: asking for another number closes the earlier challenge", async () => {
      const user = await makeUser();
      const [a, b] = [nextPhone(), nextPhone()];
      randoms = [1111, 2222];
      await request(user, a);
      advance(31);
      await request(user, b);
      expect((await challengeRows(a))[0]).toMatchObject({ code: null });
      expect((await challengeRows(b))[0]).toMatchObject({ code: "02222", invalidated_at: null });
    });

    it("counts in the same per-phone buckets as sign-in, in both directions", async () => {
      const next = nextPhone();
      // Five sign-in sends to the number in the last hour block a phone change to it.
      for (let i = 0; i < 5; i += 1) {
        await pool.query("INSERT INTO otp_send_events (phone_e164, ip_hash, sent_at) VALUES ($1, $2, $3)", [next, `other-${i}`, new Date(clock.getTime() - (40 + i) * 60 * 1000)]);
      }
      const user = await makeUser();
      const error = await failure(request(user, next));
      expect(error).toMatchObject({ statusCode: 429, data: { code: "otp_rate_limited" } });
      expect(error!.data.retryAfter).toBeGreaterThan(0);
      expect(sent).toEqual([]);

      // And phone-change sends count against a later sign-in request for that number.
      const target = nextPhone();
      const askers = [await makeUser(), await makeUser(), await makeUser()];
      for (let i = 0; i < 5; i += 1) {
        await request(askers[i % 3]!, target, deps(), `ip-${i}`);
        advance(31);
      }
      const signIn = await failure(requestOtp({ phone: target, locale: "fa", ipHash: "ip-login" }, { ...deps() }));
      expect(signIn).toMatchObject({ statusCode: 429, data: { code: "otp_rate_limited" } });
    });

    it("counts in the same per-IP buckets as sign-in", async () => {
      for (let i = 0; i < 30; i += 1) {
        await pool.query("INSERT INTO otp_send_events (phone_e164, ip_hash, sent_at) VALUES ($1, $2, $3)", [nextPhone(), IP, new Date(clock.getTime() - (i + 1) * 60 * 1000)]);
      }
      const user = await makeUser();
      expect(await failure(request(user, nextPhone()))).toMatchObject({ statusCode: 429, data: { code: "otp_rate_limited" } });
    });

    it("shares the 30-second resend interval measured from the last send to that number", async () => {
      const next = nextPhone();
      await pool.query("INSERT INTO otp_send_events (phone_e164, ip_hash, sent_at) VALUES ($1, 'x', $2)", [next, new Date(clock.getTime() - 10_000)]);
      const user = await makeUser();
      const error = await failure(request(user, next));
      expect(error).toMatchObject({ statusCode: 429, data: { code: "otp_resend_too_soon", retryAfter: 20 } });
    });

    it("allows at most 5 requests per user per hour, then lifts as the oldest ages out", async () => {
      const user = await makeUser();
      for (let i = 0; i < 5; i += 1) {
        await request(user, nextPhone(), deps(), `ip-${i}`);
        advance(60);
      }
      const error = await failure(request(user, nextPhone(), deps(), "ip-6"));
      expect(error).toMatchObject({ statusCode: 429, data: { code: "otp_rate_limited" } });
      // The oldest send was 300 s ago; it leaves the one-hour window in 3300 s.
      expect(error!.data.retryAfter).toBe(3300);
      // Another user is unaffected.
      const other = await makeUser();
      await expect(request(other, nextPhone(), deps(), "ip-7")).resolves.toMatchObject({ resendIn: 30 });
      advance(3300);
      await expect(request(user, nextPhone(), deps(), "ip-8")).resolves.toMatchObject({ resendIn: 30 });
    });

    it("on a provider failure answers 503, records no send and keeps the challenge for an immediate retry", async () => {
      const user = await makeUser();
      const next = nextPhone();
      smsBehavior = "fail";
      expect(await failure(request(user, next))).toMatchObject({ statusCode: 503, data: { code: "sms_unavailable" } });
      expect(await count("SELECT count(*) FROM otp_send_events")).toBe(0);
      expect(await challengeRows(next)).toHaveLength(1);
      smsBehavior = "ok";
      await expect(request(user, next)).resolves.toMatchObject({ phone: next });
    });
  });

  describe("verify", () => {
    async function requested(user: Account, code = 1234) {
      const next = nextPhone();
      randoms = [code];
      await request(user, next);
      return { next, code: String(code).padStart(5, "0") };
    }

    it("replaces the phone in one step: verified now, challenge consumed and its code cleared", async () => {
      const user = await makeUser();
      const { next, code } = await requested(user);
      advance(30);
      expect(await verify(user, next, code)).toEqual({ phone: next });
      const row = await phoneOf(user.id);
      expect(row.phone_e164).toBe(next);
      expect(row.phone_verified_at).toEqual(clock);
      const [challenge] = await challengeRows(next);
      expect(challenge).toMatchObject({ code: null, attempt_count: 1 });
      expect(challenge!.consumed_at).toEqual(clock);
    });

    it("sends no SMS at all at verification, and none to the old number during the flow", async () => {
      const user = await makeUser();
      const { next, code } = await requested(user);
      const before = sent.length;
      await verify(user, next, code);
      expect(sent).toHaveLength(before);
      expect(sent.every((message) => message.recipient === next)).toBe(true);
    });

    it("revokes every other session of the user, keeps the current one and leaves other users alone", async () => {
      const user = await makeUser();
      const second = await makeSession(user.id);
      const third = await makeSession(user.id);
      const stranger = await makeUser();
      const { next, code } = await requested(user);
      await verify(user, next, code);
      const rows = Object.fromEntries((await sessionRows(user.id)).map((row) => [row.id, row]));
      expect(rows[user.sessionId]!.revoked_at).toBeNull();
      for (const id of [second, third]) expect(rows[id]).toMatchObject({ revoked_reason: "phone_changed" });
      expect(rows[second]!.revoked_at).not.toBeNull();
      expect((await sessionRows(stranger.id))[0]!.revoked_at).toBeNull();
    });

    it("leaves the account, its sessions and the old phone alone on a wrong code and counts the attempt", async () => {
      const user = await makeUser();
      const { next } = await requested(user, 1234);
      expect(await failure(verify(user, next, "99999"))).toMatchObject({ statusCode: 422, data: { code: "otp_incorrect" } });
      expect((await phoneOf(user.id)).phone_e164).toBe(user.phone);
      expect((await challengeRows(next))[0]).toMatchObject({ attempt_count: 1, code: "01234" });
    });

    it("locks the challenge on the tenth wrong code and clears the code", async () => {
      const user = await makeUser();
      const { next, code } = await requested(user);
      for (let i = 0; i < 9; i += 1) expect(await failure(verify(user, next, "99999"))).toMatchObject({ data: { code: "otp_incorrect" } });
      expect(await failure(verify(user, next, "99999"))).toMatchObject({ statusCode: 422, data: { code: "otp_attempts_exceeded" } });
      expect((await challengeRows(next))[0]).toMatchObject({ code: null, attempt_count: 10 });
      expect(await failure(verify(user, next, code))).toMatchObject({ data: { code: "otp_expired" } });
      expect((await phoneOf(user.id)).phone_e164).toBe(user.phone);
    });

    it("rejects an expired code (two minutes) and clears it", async () => {
      const user = await makeUser();
      const { next, code } = await requested(user);
      advance(120);
      expect(await failure(verify(user, next, code))).toMatchObject({ statusCode: 422, data: { code: "otp_expired" } });
      expect((await challengeRows(next))[0]).toMatchObject({ code: null });
      expect((await phoneOf(user.id)).phone_e164).toBe(user.phone);
    });

    it("accepts the code one second before it expires", async () => {
      const user = await makeUser();
      const { next, code } = await requested(user);
      advance(119);
      await expect(verify(user, next, code)).resolves.toEqual({ phone: next });
    });

    it("answers expired when there is no challenge for the number", async () => {
      const user = await makeUser();
      expect(await failure(verify(user, nextPhone(), "12345"))).toMatchObject({ statusCode: 422, data: { code: "otp_expired" } });
    });

    it("cannot be completed with a code consumed already", async () => {
      const user = await makeUser();
      const { next, code } = await requested(user);
      await verify(user, next, code);
      expect(await failure(verify(user, next, code))).toMatchObject({ data: { code: "otp_expired" } });
    });

    it("binds the challenge to the requester: another user's verify is expired and burns no attempt", async () => {
      const owner = await makeUser();
      const intruder = await makeUser();
      const { next, code } = await requested(owner);
      for (let i = 0; i < 12; i += 1) expect(await failure(verify(intruder, next, code))).toMatchObject({ data: { code: "otp_expired" } });
      expect((await challengeRows(next))[0]).toMatchObject({ attempt_count: 0, code: "01234" });
      expect((await phoneOf(intruder.id)).phone_e164).toBe(intruder.phone);
      await expect(verify(owner, next, code)).resolves.toEqual({ phone: next });
    });

    it.each([["active"], ["disabled"]] as const)("rejects a number that belongs to another %s account only after the right code, keeping the phone unchanged", async (status) => {
      const user = await makeUser();
      const holder = await makeUser(status);
      randoms = [1234];
      const response = await request(user, holder.phone);
      expect(Object.keys(response).sort()).toEqual(["expiresIn", "phone", "resendIn"]);
      // A wrong code is the ordinary incorrect answer: nothing reveals the number is taken.
      expect(await failure(verify(user, holder.phone, "99999"))).toMatchObject({ statusCode: 422, data: { code: "otp_incorrect" } });
      const error = await failure(verify(user, holder.phone, "01234"));
      expect(error).toMatchObject({ statusCode: 409, data: { code: "phone_in_use" } });
      expect((await phoneOf(user.id)).phone_e164).toBe(user.phone);
      expect((await phoneOf(holder.id)).phone_e164).toBe(holder.phone);
      expect((await sessionRows(user.id)).every((row) => row.revoked_at === null)).toBe(true);
      // The proof is spent: the challenge is closed and its code cleared.
      expect((await challengeRows(holder.phone))[0]).toMatchObject({ code: null });
    });

    it("lets only the requester take the number when two users verify it at once", async () => {
      const [a, b] = [await makeUser(), await makeUser()];
      const next = nextPhone();
      randoms = [1111];
      await request(a, next);
      const results = await Promise.all([failure(verify(a, next, "01111")), failure(verify(b, next, "01111"))]);
      expect(results.filter((result) => result === null)).toHaveLength(1);
      const owners = await q("SELECT id FROM users WHERE phone_e164 = $1", [next]);
      expect(owners).toEqual([{ id: a.id }]);
    });

    it("turns a lost race on the unique phone index into phone_in_use and closes the challenge", async () => {
      const user = await makeUser();
      const { next, code } = await requested(user);
      // Another connection has inserted the number but not committed: invisible to the pre-check, it
      // makes our UPDATE wait on the unique index and then fail once it commits.
      const rival = await pool.connect();
      await rival.query("BEGIN");
      await rival.query("INSERT INTO users (phone_e164) VALUES ($1)", [next]);
      const pending = failure(verify(user, next, code));
      await new Promise((resolve) => setTimeout(resolve, 300));
      await rival.query("COMMIT");
      rival.release();
      expect(await pending).toMatchObject({ statusCode: 409, data: { code: "phone_in_use" } });
      expect((await phoneOf(user.id)).phone_e164).toBe(user.phone);
      expect((await challengeRows(next))[0]).toMatchObject({ code: null });
      expect((await sessionRows(user.id)).every((row) => row.revoked_at === null)).toBe(true);
    });

    describe("admin Telegram subscription", () => {
      async function bind(userId: string, status: "active" | "stopped" = "active") {
        const telegramId = 900_000_000 + Math.floor(Math.random() * 1_000_000);
        const ended = status === "active" ? "NULL" : "now()";
        return (
          await q(
            `INSERT INTO admin_telegram_bindings (admin_user_id, telegram_user_id, chat_id, phone_e164, status, ended_at)
             VALUES ($1, $2, $2, (SELECT phone_e164 FROM users WHERE id = $1), $3, ${ended}) RETURNING id`,
            [userId, telegramId, status],
          )
        )[0]!.id as string;
      }

      it("invalidates the active binding and writes one audit event with no phone, code or Telegram payload", async () => {
        const adminUser = await makeUser();
        const bindingId = await bind(adminUser.id);
        const { next, code } = await requested(adminUser);
        await verify(adminUser, next, code);
        const [binding] = await q("SELECT status, ended_at, ended_reason FROM admin_telegram_bindings WHERE id = $1", [bindingId]);
        expect(binding).toMatchObject({ status: "invalidated", ended_reason: "phone_changed" });
        expect(binding!.ended_at).toEqual(clock);
        const events = await q("SELECT * FROM admin_audit_events WHERE entity_id = $1", [bindingId]);
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({ actor_user_id: adminUser.id, action: "telegram-binding.invalidate", entity_type: "admin_telegram_binding", outcome: "success" });
        expect(events[0]!.change_summary).toEqual({ reason: "phone_changed" });
        const serialized = JSON.stringify(events[0]);
        expect(serialized).not.toContain(next);
        expect(serialized).not.toContain(adminUser.phone);
        expect(serialized).not.toContain(code);
      });

      it("leaves a stopped binding alone and writes no audit event for an account without a subscription", async () => {
        const adminUser = await makeUser();
        const stoppedId = await bind(adminUser.id, "stopped");
        const plain = await makeUser();
        const auditBefore = await count("SELECT count(*) FROM admin_audit_events");
        for (const account of [adminUser, plain]) {
          const { next, code } = await requested(account);
          await verify(account, next, code);
          advance(1);
        }
        expect((await q("SELECT status FROM admin_telegram_bindings WHERE id = $1", [stoppedId]))[0]!.status).toBe("stopped");
        expect(await count("SELECT count(*) FROM admin_audit_events")).toBe(auditBefore);
      });

      it("keeps the binding when the change is rejected", async () => {
        const adminUser = await makeUser();
        const bindingId = await bind(adminUser.id);
        const holder = await makeUser();
        randoms = [1234];
        await request(adminUser, holder.phone);
        await failure(verify(adminUser, holder.phone, "01234"));
        expect((await q("SELECT status FROM admin_telegram_bindings WHERE id = $1", [bindingId]))[0]!.status).toBe("active");
      });
    });

    it("never writes a code into audit rows or logs-bound tables beyond the active challenge", async () => {
      const user = await makeUser();
      const { next, code } = await requested(user);
      await verify(user, next, code);
      expect(await count("SELECT count(*) FROM otp_challenges WHERE code IS NOT NULL AND (consumed_at IS NOT NULL OR invalidated_at IS NOT NULL)")).toBe(0);
      expect(await count("SELECT count(*) FROM admin_audit_events WHERE change_summary::text LIKE $1", [`%${code}%`])).toBe(0);
    });
  });
});
