// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as schema from "../../../server/database/schema";
import {
  hashSessionToken,
  verifyOtp,
  type VerifyOtpDeps,
} from "../../../server/services/auth.service";
import { disableAccount } from "../../../server/services/account-access.service";
import { authorizePermission, authorizeUser } from "../../../server/services/authorization";
import { logout, resolveSession, toSessionPayload } from "../../../server/services/session.service";

// Real-PostgreSQL contract for `otp/verify` and the session read. Needs TEST_DATABASE_ADMIN_URL.
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const suite = adminUrl ? describe : describe.skip;
const DB_NAME = `perfume_verify_test_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
let admin: pg.Client;
let pool: pg.Pool;
let db: ReturnType<typeof drizzle<typeof schema>>;

const urlFor = (database: string) => {
  const url = new URL(adminUrl!);
  url.pathname = `/${database}`;
  return url.toString();
};

const PHONE = "+989120000000";
const CODE = "01234";
const DAY = 86_400;
let clock: Date;
let tokenCounter: number;
const deps = (overrides: Partial<VerifyOtpDeps> = {}): VerifyOtpDeps => ({
  db,
  now: () => clock,
  randomBytes: () => Buffer.alloc(32, ++tokenCounter),
  ...overrides,
});
const advance = (seconds: number) => {
  clock = new Date(clock.getTime() + seconds * 1000);
};
const verify = (
  code = CODE,
  extra: Partial<Parameters<typeof verifyOtp>[0]> = {},
  d = deps(),
) => verifyOtp({ phone: PHONE, code, userAgent: "vitest", ...extra }, d);
const failure = async (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: { statusCode: number; data: { code: string } }) => error,
  );
const q = async (sql: string, params: unknown[] = []) =>
  (await pool.query(sql, params)).rows;
const count = async (table: string) =>
  Number((await q(`SELECT count(*) FROM ${table}`))[0].count);

async function issueChallenge(code = CODE, phone = PHONE, ageSeconds = 0) {
  const issued = new Date(clock.getTime() - ageSeconds * 1000);
  await pool.query(
    "INSERT INTO otp_challenges (phone_e164, purpose, code, issued_at, expires_at, last_sent_at) VALUES ($1,'login',$2,$3,$4,$3)",
    [phone, code, issued, new Date(issued.getTime() + 120_000)],
  );
}
async function makeUser(
  phone: string,
  status: "active" | "disabled" = "active",
) {
  return (
    await q(
      "INSERT INTO users (phone_e164, status) VALUES ($1,$2) RETURNING id",
      [phone, status],
    )
  )[0].id as string;
}
async function grantRole(userId: string) {
  const role = (
    await q("INSERT INTO roles (name) VALUES ($1) RETURNING id", [
      `role-${randomUUID()}`,
    ])
  )[0].id;
  await pool.query(
    "INSERT INTO permissions (key) VALUES ('view-orders') ON CONFLICT DO NOTHING",
  );
  await pool.query(
    "INSERT INTO permissions (key) VALUES ('view-users') ON CONFLICT DO NOTHING",
  );
  await pool.query(
    "INSERT INTO role_permissions (role_id, permission_key) VALUES ($1,'view-users'), ($1,'view-orders')",
    [role],
  );
  await pool.query("INSERT INTO user_roles (user_id, role_id) VALUES ($1,$2)", [
    userId,
    role,
  ]);
}

suite("POST otp/verify service", () => {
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
    // The audit table is append-only by trigger; account actions write to it, so it is cleared the way the fixtures do.
    await pool.query("ALTER TABLE admin_audit_events DISABLE TRIGGER ALL");
    await pool.query("DELETE FROM admin_audit_events");
    await pool.query("ALTER TABLE admin_audit_events ENABLE TRIGGER ALL");
    for (const table of [
      "auth_sessions",
      "otp_challenges",
      "otp_send_events",
      "user_roles",
      "role_permissions",
      "roles",
      "users",
    ]) {
      await pool.query(`DELETE FROM ${table}`);
    }
    await pool.query("DELETE FROM permissions");
    clock = new Date("2026-10-18T12:00:00.000Z");
    tokenCounter = 0;
  });

  it("registers an unknown phone as a normal user and creates a session", async () => {
    await issueChallenge();
    const session = await verify();
    const [user] = await q("SELECT * FROM users WHERE phone_e164 = $1", [
      PHONE,
    ]);
    expect(user).toMatchObject({
      status: "active",
      is_default_admin: false,
      given_name: null,
      family_name: null,
    });
    expect(user.phone_verified_at).toEqual(clock);
    expect(await count("user_roles")).toBe(0);
    const [row] = await q("SELECT * FROM auth_sessions");
    expect(row.user_id).toBe(user.id);
    expect(row.token_hash).toBe(hashSessionToken(session.token));
    expect(row.token_hash).not.toContain(session.token);
    expect(row.absolute_expires_at).toEqual(
      new Date(clock.getTime() + 90 * DAY * 1000),
    );
    expect(row.idle_expires_at).toEqual(
      new Date(clock.getTime() + 30 * DAY * 1000),
    );
    expect(session.absoluteExpiresAt).toEqual(row.absolute_expires_at);
    const [challenge] = await q("SELECT * FROM otp_challenges");
    expect(challenge.consumed_at).toEqual(clock);
    expect(challenge.code).toBeNull();
  });

  it("signs in an existing user without creating a second account", async () => {
    const id = await makeUser(PHONE);
    await issueChallenge();
    const session = await verify();
    expect(session.userId).toBe(id);
    expect(await count("users")).toBe(1);
    expect(
      (await q("SELECT phone_verified_at FROM users"))[0].phone_verified_at,
    ).not.toBeNull();
  });

  it("gives an account that holds a role the admin lifetime", async () => {
    await grantRole(await makeUser(PHONE));
    await issueChallenge();
    await verify();
    const [row] = await q("SELECT * FROM auth_sessions");
    expect(row.absolute_expires_at).toEqual(
      new Date(clock.getTime() + 12 * 3600 * 1000),
    );
    expect(row.idle_expires_at).toEqual(
      new Date(clock.getTime() + 30 * 60 * 1000),
    );
  });

  it("counts a wrong code atomically and keeps the challenge", async () => {
    await issueChallenge();
    expect(await failure(verify("99999"))).toMatchObject({
      statusCode: 422,
      data: { code: "otp_incorrect" },
    });
    expect(await failure(verify("11111"))).toMatchObject({
      data: { code: "otp_incorrect" },
    });
    const [challenge] = await q("SELECT * FROM otp_challenges");
    expect(challenge.attempt_count).toBe(2);
    expect(challenge.code).toBe(CODE);
    expect(await count("auth_sessions")).toBe(0);
    expect(await count("users")).toBe(0);
  });

  it("rejects the tenth wrong code as attempts exceeded, clears the code, then reports expired", async () => {
    await issueChallenge();
    for (let i = 0; i < 9; i += 1) {
      expect(await failure(verify("99999"))).toMatchObject({
        data: { code: "otp_incorrect" },
      });
    }
    expect(await failure(verify("99999"))).toMatchObject({
      statusCode: 422,
      data: { code: "otp_attempts_exceeded" },
    });
    const [challenge] = await q("SELECT * FROM otp_challenges");
    expect(challenge.invalidated_at).not.toBeNull();
    expect(challenge.code).toBeNull();
    expect(await failure(verify(CODE))).toMatchObject({
      data: { code: "otp_expired" },
    });
    expect(await count("auth_sessions")).toBe(0);
  });

  it("accepts the correct code on the tenth attempt", async () => {
    await issueChallenge();
    for (let i = 0; i < 9; i += 1) await failure(verify("99999"));
    await expect(verify(CODE)).resolves.toMatchObject({
      token: expect.any(String),
    });
  });

  it("rejects an expired code and clears it", async () => {
    await issueChallenge();
    advance(121);
    expect(await failure(verify())).toMatchObject({
      statusCode: 422,
      data: { code: "otp_expired" },
    });
    const [challenge] = await q("SELECT * FROM otp_challenges");
    expect(challenge.code).toBeNull();
    expect(challenge.invalidated_at).not.toBeNull();
    expect(await count("users")).toBe(0);
  });

  it("answers expired when there is no challenge, and when a code was already consumed", async () => {
    expect(await failure(verify())).toMatchObject({
      data: { code: "otp_expired" },
    });
    await issueChallenge();
    await verify();
    expect(await failure(verify())).toMatchObject({
      data: { code: "otp_expired" },
    });
  });

  it("never reveals a disabled account: a correct code answers like a wrong one and issues nothing", async () => {
    await makeUser(PHONE, "disabled");
    await issueChallenge();
    const disabled = await failure(verify(CODE));
    const wrong = await failure(verify("99999"));
    expect(disabled).toMatchObject({
      statusCode: 422,
      data: { code: "otp_incorrect" },
    });
    expect({ status: disabled!.statusCode, code: disabled!.data.code }).toEqual(
      { status: wrong!.statusCode, code: wrong!.data.code },
    );
    expect(await count("auth_sessions")).toBe(0);
    expect(
      (await q("SELECT consumed_at FROM otp_challenges"))[0].consumed_at,
    ).toBeNull();
  });

  it("commits user, session and consumed challenge together or none of them", async () => {
    await issueChallenge();
    await verify(
      CODE,
      { phone: PHONE },
      deps({ randomBytes: () => Buffer.alloc(32, 7) }),
    );
    // Second sign-in produces the same token hash, so the session insert fails the unique index.
    const OTHER = "+989121111111";
    await issueChallenge(CODE, OTHER);
    const error = await failure(
      verify(
        CODE,
        { phone: OTHER },
        deps({ randomBytes: () => Buffer.alloc(32, 7) }),
      ),
    );
    expect(error).not.toBeNull();
    expect(
      await q("SELECT 1 FROM users WHERE phone_e164 = $1", [OTHER]),
    ).toHaveLength(0);
    const [challenge] = await q(
      "SELECT * FROM otp_challenges WHERE phone_e164 = $1",
      [OTHER],
    );
    expect(challenge.consumed_at).toBeNull();
    expect(challenge.code).toBe(CODE);
  });

  it("revokes only this browser's current session when signing in again", async () => {
    await makeUser(PHONE);
    await issueChallenge();
    const first = await verify();
    await issueChallenge(CODE, PHONE);
    // a second device on the same account
    await pool.query(
      "UPDATE otp_challenges SET consumed_at = now(), code = NULL WHERE consumed_at IS NULL",
    );
    await issueChallenge();
    const second = await verify();
    await pool.query(
      "UPDATE otp_challenges SET consumed_at = now(), code = NULL WHERE consumed_at IS NULL",
    );
    await issueChallenge();
    const third = await verify(CODE, { currentTokenHash: first.tokenHash });
    const rows = await q(
      "SELECT token_hash, revoked_at, revoked_reason FROM auth_sessions",
    );
    const byHash = Object.fromEntries(rows.map((r) => [r.token_hash, r]));
    expect(byHash[first.tokenHash].revoked_reason).toBe("replaced");
    expect(byHash[second.tokenHash].revoked_at).toBeNull();
    expect(byHash[third.tokenHash].revoked_at).toBeNull();
  });

  it("lets only one of two simultaneous correct verifications create a session", async () => {
    await issueChallenge();
    const results = await Promise.allSettled([verify(), verify()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await count("auth_sessions")).toBe(1);
  });

  describe("session read", () => {
    const at = () => ({ db, now: () => clock });
    async function signIn(phone = PHONE) {
      await issueChallenge(CODE, phone);
      return verifyOtp({ phone, code: CODE, userAgent: null }, deps());
    }

    it("resolves a live session and exposes only the documented fields", async () => {
      await pool.query(
        "UPDATE users SET given_name = 'Sara' WHERE phone_e164 = $1",
        [PHONE],
      );
      const session = await signIn();
      await pool.query(
        "UPDATE users SET given_name = 'Sara', family_name = NULL WHERE id = $1",
        [session.userId],
      );
      const payload = toSessionPayload(
        await resolveSession(session.tokenHash, at()),
      );
      expect(payload).toEqual({
        loggedIn: true,
        user: {
          givenName: "Sara",
          familyName: null,
          isAdmin: false,
          permissions: [],
        },
      });
      expect(JSON.stringify(payload)).not.toContain(PHONE);
      expect(JSON.stringify(payload)).not.toContain(session.userId);
    });

    it("returns permission keys only for an admin, without a role list", async () => {
      const session = await signIn();
      await grantRole(session.userId);
      const payload = toSessionPayload(
        await resolveSession(session.tokenHash, at()),
      );
      expect(payload.user).toEqual({
        givenName: null,
        familyName: null,
        isAdmin: true,
        permissions: ["view-orders", "view-users"],
      });
    });

    it("is a guest for unknown, revoked and disabled sessions", async () => {
      expect(
        toSessionPayload(await resolveSession("0".repeat(64), at())),
      ).toEqual({ loggedIn: false });
      const session = await signIn();
      await pool.query(
        "UPDATE auth_sessions SET revoked_at = now(), revoked_reason = 'logout'",
      );
      expect(await resolveSession(session.tokenHash, at())).toBeNull();
      await pool.query("UPDATE auth_sessions SET revoked_at = NULL");
      await pool.query("UPDATE users SET status = 'disabled' WHERE id = $1", [
        session.userId,
      ]);
      expect(await resolveSession(session.tokenHash, at())).toBeNull();
    });

    it("expires a user session after 30 idle days or 90 days from creation", async () => {
      const session = await signIn();
      advance(30 * DAY - 60);
      expect(await resolveSession(session.tokenHash, at())).not.toBeNull();
      advance(30 * DAY + 61);
      expect(await resolveSession(session.tokenHash, at())).toBeNull();
    });

    it("expires by absolute lifetime even when active", async () => {
      const session = await signIn();
      for (let day = 0; day < 89; day += 1) {
        advance(DAY);
        expect(await resolveSession(session.tokenHash, at())).not.toBeNull();
      }
      advance(DAY + 1);
      expect(await resolveSession(session.tokenHash, at())).toBeNull();
    });

    it("applies the admin policy once a role is granted to an older user session", async () => {
      const session = await signIn();
      advance(2 * 3600);
      expect(await resolveSession(session.tokenHash, at())).not.toBeNull();
      await grantRole(session.userId);
      advance(31 * 60);
      expect(await resolveSession(session.tokenHash, at())).toBeNull();
    });

    it("expires an admin session after 12 hours from creation", async () => {
      await grantRole(await makeUser(PHONE));
      const session = await signIn();
      // active every 20 minutes, so only the 12 h absolute limit can end it
      for (let step = 0; step < 35; step += 1) {
        advance(20 * 60);
        expect(await resolveSession(session.tokenHash, at())).not.toBeNull();
      }
      advance(20 * 60 + 1);
      expect(await resolveSession(session.tokenHash, at())).toBeNull();
    });

    describe("lifecycle and guards", () => {
    const guard = async (tokenHash: string, key: "view-users" | "view-orders") => {
      try {
        authorizePermission(await resolveSession(tokenHash, at()), key);
        return "allowed";
      } catch (error) {
        return (error as { statusCode: number }).statusCode;
      }
    };

    it("logout revokes only the current session, is idempotent, and the cookie never works again", async () => {
      const first = await signIn();
      await pool.query("UPDATE otp_challenges SET consumed_at = now(), code = NULL WHERE consumed_at IS NULL");
      const second = await signIn();
      await logout(first.tokenHash, at());
      await logout(first.tokenHash, at());
      expect(await resolveSession(first.tokenHash, at())).toBeNull();
      expect(await resolveSession(second.tokenHash, at())).not.toBeNull();
      const [row] = await q("SELECT revoked_reason FROM auth_sessions WHERE token_hash = $1", [first.tokenHash]);
      expect(row.revoked_reason).toBe("logout");
    });

    it("logs out a guest, an unknown token and a revoked token without changing anything", async () => {
      const session = await signIn();
      await expect(logout(null, at())).resolves.toBeUndefined();
      await expect(logout("f".repeat(64), at())).resolves.toBeUndefined();
      expect(await resolveSession(session.tokenHash, at())).not.toBeNull();
    });

    // The acting admin of an account action: a row of its own, since the audit event references it.
    const request = async () => {
      const [actor] = await q("INSERT INTO users (phone_e164) VALUES ($1) RETURNING id", [`+9891${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`]);
      return { actor: { userId: actor.id as string, isSuper: false }, context: { actorUserId: actor.id as string }, reason: "Chargeback abuse" };
    };

    it("disabling an account revokes every one of its sessions and nobody else's", async () => {
      const mine = await signIn();
      await pool.query("UPDATE otp_challenges SET consumed_at = now(), code = NULL WHERE consumed_at IS NULL");
      const mineToo = await signIn();
      const other = await signIn("+989121111111");
      await disableAccount(mine.userId, at(), await request());
      expect(await resolveSession(mine.tokenHash, at())).toBeNull();
      expect(await resolveSession(mineToo.tokenHash, at())).toBeNull();
      expect(await resolveSession(other.tokenHash, at())).not.toBeNull();
      const rows = await q("SELECT revoked_reason FROM auth_sessions WHERE user_id = $1", [mine.userId]);
      expect(rows.map((r) => r.revoked_reason)).toEqual(["account_disabled", "account_disabled"]);
    });

    it("never disables the default admin", async () => {
      const id = (await q("INSERT INTO users (phone_e164, is_default_admin) VALUES ('+989129999999', true) RETURNING id"))[0].id;
      await expect(disableAccount(id, at(), await request())).rejects.toMatchObject({ statusCode: 409, data: { code: "default_admin_protected" } });
      expect((await q("SELECT status FROM users WHERE id = $1", [id]))[0].status).toBe("active");
    });

    it("a demoted admin loses admin access on the next request and takes the user lifetime", async () => {
      const session = await signIn();
      await grantRole(session.userId);
      expect(await guard(session.tokenHash, "view-users")).toBe("allowed");
      await pool.query("DELETE FROM user_roles WHERE user_id = $1", [session.userId]);
      expect(await guard(session.tokenHash, "view-users")).toBe(403);
      // 31 idle minutes would have ended an admin session, but the account is a user again
      advance(31 * 60);
      expect(await resolveSession(session.tokenHash, at())).not.toBeNull();
    });

    it("removing a permission from the last role denies the next request that needs it", async () => {
      const session = await signIn();
      await grantRole(session.userId);
      expect(await guard(session.tokenHash, "view-orders")).toBe("allowed");
      await pool.query("DELETE FROM role_permissions WHERE permission_key = 'view-orders'");
      expect(await guard(session.tokenHash, "view-orders")).toBe(403);
      expect(await guard(session.tokenHash, "view-users")).toBe("allowed");
    });

    it("answers 401 for no, expired, revoked and disabled sessions, 403 for a non-admin", async () => {
      expect(await guard("0".repeat(64), "view-users")).toBe(401);
      const session = await signIn();
      expect(await guard(session.tokenHash, "view-users")).toBe(403);
      await grantRole(session.userId);
      advance(31 * 60);
      expect(await guard(session.tokenHash, "view-users")).toBe(401);
      expect(() => authorizeUser(null)).toThrow();
    });
  });

  it("writes activity at most once per minute", async () => {
      const session = await signIn();
      const lastSeen = async () =>
        (await q("SELECT last_seen_at FROM auth_sessions"))[0]
          .last_seen_at as Date;
      const start = await lastSeen();
      for (let i = 0; i < 10; i += 1) {
        advance(5);
        await resolveSession(session.tokenHash, at());
      }
      expect(await lastSeen()).toEqual(start);
      advance(20);
      await resolveSession(session.tokenHash, at());
      expect(await lastSeen()).toEqual(clock);
      expect(
        (await q("SELECT idle_expires_at FROM auth_sessions"))[0]
          .idle_expires_at,
      ).toEqual(new Date(clock.getTime() + 30 * DAY * 1000));
    });
  });
});
