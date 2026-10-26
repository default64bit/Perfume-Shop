// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PERMISSION_KEYS } from "../../shared/constants/permissions";
import { userNamesSchema, userReasonBodySchema } from "../../shared/schemas/admin-users";
import { disableUser, enableUser, updateUserNames } from "../../server/services/admin-users.service";
import { resolveSession } from "../../server/services/session.service";
import { createAccessFactory } from "../fixtures/access-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the account actions (admin-users spec): editing names, disabling and
// re-enabling, each refusal, session revocation, Telegram invalidation, the audit events, the row
// lock, and that a re-enabled admin gets access back through the roles it kept.
const ZERO = "00000000-0000-4000-8000-000000000000";

dbSuite("admin users account actions", () => {
  const fx = useCatalogFixtures();
  const access = createAccessFactory(fx.q);
  let actorId: string;
  let actor: { userId: string; isSuper: boolean };
  const deps = () => ({ db: fx.db });
  const ctx = () => ({ actorUserId: actorId, correlationId: "req-1" });
  const failure = async (promise: Promise<unknown>) =>
    (await promise.then(() => null, (error: unknown) => error)) as { statusCode: number; data: { code: string } } | null;
  // The handler parses the body first (trimming); the helpers do the same.
  const rename = (id: string, names: { givenName: string; familyName: string }) => updateUserNames(deps(), ctx(), id, userNamesSchema.parse(names));
  const disable = (id: string, reason = "Chargeback abuse", who = actor) => disableUser(deps(), who, { ...ctx(), actorUserId: who.userId }, id, userReasonBodySchema.parse({ reason }).reason);
  const enable = (id: string, reason = "Resolved with the customer", who = actor) => enableUser(deps(), who, { ...ctx(), actorUserId: who.userId }, id, userReasonBodySchema.parse({ reason }).reason);
  const audits = (action?: string) =>
    fx.q(`SELECT * FROM admin_audit_events ${action ? "WHERE action = $1" : ""} ORDER BY created_at, id`, action ? [action] : []);
  const statusOf = async (id: string) => (await fx.q("SELECT status FROM users WHERE id = $1", [id]))[0]!.status as string;
  let tokens = 0;
  const session = async (userId: string) => {
    tokens += 1;
    const tokenHash = tokens.toString(16).padStart(64, "0");
    await fx.q(
      "INSERT INTO auth_sessions (user_id, token_hash, last_seen_at, idle_expires_at, absolute_expires_at) VALUES ($1,$2,now(),now() + interval '1 hour',now() + interval '1 day')",
      [userId, tokenHash],
    );
    return tokenHash;
  };
  const alive = async (tokenHash: string) => (await resolveSession(tokenHash, { db: fx.db, now: () => new Date() })) !== null;
  const binding = (adminUserId: string) =>
    fx.q(
      "INSERT INTO admin_telegram_bindings (admin_user_id, telegram_user_id, chat_id, phone_e164) VALUES ($1, $2, $2, '+989120000000') RETURNING id",
      [adminUserId, Math.floor(Math.random() * 1_000_000_000)],
    ).then((rows) => rows[0]!.id as string);

  beforeEach(async () => {
    for (const key of PERMISSION_KEYS) await fx.q("INSERT INTO permissions (key) VALUES ($1) ON CONFLICT DO NOTHING", [key]);
    // An ordinary custom-role admin acts unless a test needs a super one.
    const acting = await access.admin({ permissions: ["disable-users", "edit-users"] });
    actorId = acting.id;
    actor = { userId: acting.id, isSuper: false };
  });
  afterEach(async () => {
    await fx.q("DELETE FROM admin_telegram_bindings");
    await fx.q("DELETE FROM auth_sessions");
    await fx.q("DELETE FROM user_roles");
    await fx.q("ALTER TABLE roles DISABLE TRIGGER roles_protect_super");
    await fx.q("ALTER TABLE role_permissions DISABLE TRIGGER role_permissions_protect_super");
    await fx.q("DELETE FROM roles");
    await fx.q("ALTER TABLE roles ENABLE TRIGGER roles_protect_super");
    await fx.q("ALTER TABLE role_permissions ENABLE TRIGGER role_permissions_protect_super");
  });

  describe("editing names", () => {
    it("changes both names, trims them, and answers the user", async () => {
      const shopper = await access.user({ givenName: "Old", familyName: "Name" });
      const updated = await rename(shopper.id, { givenName: "  Mina ", familyName: "Rad" });
      expect(updated).toMatchObject({ id: shopper.id, givenName: "Mina", familyName: "Rad", phoneE164: shopper.phone });
      expect((await fx.q("SELECT given_name, family_name FROM users WHERE id = $1", [shopper.id]))[0]).toEqual({ given_name: "Mina", family_name: "Rad" });
    });

    it("audits user.update with the names of the changed fields and never their values", async () => {
      const shopper = await access.user({ givenName: "Same", familyName: "Before" });
      await rename(shopper.id, { givenName: "Same", familyName: "After" });
      const [event, ...rest] = await audits("user.update");
      expect(rest).toEqual([]);
      expect(event).toMatchObject({ actor_user_id: actorId, entity_type: "user", entity_id: shopper.id, outcome: "success", correlation_id: "req-1", change_summary: { fields: ["familyName"] } });
      expect(JSON.stringify(event)).not.toContain("After");
      expect(JSON.stringify(event)).not.toContain("Before");
    });

    it("sets names on an account that had none, naming both fields", async () => {
      const shopper = await access.user();
      await rename(shopper.id, { givenName: "Ali", familyName: "Karimi" });
      expect((await audits("user.update"))[0]!.change_summary).toEqual({ fields: ["givenName", "familyName"] });
    });

    it("a save that changes nothing writes no audit event", async () => {
      const shopper = await access.user({ givenName: "Ali", familyName: "Karimi" });
      await rename(shopper.id, { givenName: "Ali", familyName: "Karimi" });
      expect(await audits("user.update")).toEqual([]);
    });

    it("works on the default admin and on one's own account", async () => {
      const owner = await access.defaultAdmin({ givenName: "Owner", familyName: "One" });
      await rename(owner.id, { givenName: "Boss", familyName: "One" });
      await rename(actorId, { givenName: "Me", familyName: "Myself" });
      expect((await audits("user.update")).length).toBe(2);
    });

    it("answers 404 for an unknown account and refuses invalid names at the schema", async () => {
      expect(await failure(rename(ZERO, { givenName: "A", familyName: "B" }))).toMatchObject({ statusCode: 404, data: { code: "not_found" } });
      expect(userNamesSchema.safeParse({ givenName: "", familyName: "B" }).success).toBe(false);
      expect(userNamesSchema.safeParse({ givenName: "A".repeat(51), familyName: "B" }).success).toBe(false);
      expect(userNamesSchema.safeParse({ givenName: "A", familyName: "B", phone: "+989120000000" }).success).toBe(false);
    });
  });

  describe("disabling", () => {
    it("disables a shopper, revokes every session and nobody else's, and audits user.disable with the reason", async () => {
      const shopper = await access.user();
      const other = await access.user();
      const [one, two] = [await session(shopper.id), await session(shopper.id)];
      const bystander = await session(other.id);
      const result = await disable(shopper.id, "  Chargeback abuse ");
      expect(result).toMatchObject({ id: shopper.id, status: "disabled", activeSessionCount: 0 });
      expect(await statusOf(shopper.id)).toBe("disabled");
      expect([await alive(one), await alive(two), await alive(bystander)]).toEqual([false, false, true]);
      expect((await fx.q("SELECT DISTINCT revoked_reason FROM auth_sessions WHERE user_id = $1", [shopper.id])).map((r) => r.revoked_reason)).toEqual(["account_disabled"]);
      const [event, ...rest] = await audits("user.disable");
      expect(rest).toEqual([]);
      expect(event).toMatchObject({
        actor_user_id: actorId, entity_type: "user", entity_id: shopper.id, outcome: "success", reason: "Chargeback abuse", correlation_id: "req-1",
        change_summary: { userId: shopper.id, wasAdmin: false, heldSuper: false, sessionsRevoked: 2 },
      });
    });

    it("disables an admin: sessions revoked, Telegram binding invalidated and audited, roles kept", async () => {
      const role = await access.role({ name: "Support", permissions: ["view-users"] });
      const target = await access.admin({ roles: [role.id] });
      const [one, two] = [await session(target.id), await session(target.id)];
      const bindingId = await binding(target.id);
      await disable(target.id);
      expect([await alive(one), await alive(two)]).toEqual([false, false]);
      const [stored] = await fx.q("SELECT status, ended_reason, ended_at FROM admin_telegram_bindings WHERE id = $1", [bindingId]);
      expect(stored).toMatchObject({ status: "invalidated", ended_reason: "account_disabled" });
      expect(stored.ended_at).toBeInstanceOf(Date);
      expect((await fx.q("SELECT role_id FROM user_roles WHERE user_id = $1", [target.id])).map((r) => r.role_id)).toEqual([role.id]);
      expect(await audits("telegram-binding.invalidate")).toMatchObject([
        { actor_user_id: actorId, entity_type: "admin_telegram_binding", entity_id: bindingId, change_summary: { reason: "account_disabled" } },
      ]);
      expect((await audits("user.disable"))[0]!.change_summary).toMatchObject({ wasAdmin: true, heldSuper: false, sessionsRevoked: 2 });
    });

    it("writes no telegram audit event when there was no active binding", async () => {
      const target = await access.user();
      await disable(target.id);
      expect(await audits("telegram-binding.invalidate")).toEqual([]);
    });

    it("lets a super actor disable a super account and records that it held super", async () => {
      const superActor = await access.superAdmin();
      const target = await access.superAdmin();
      await disable(target.id, "Left the company", { userId: superActor.id, isSuper: true });
      expect(await statusOf(target.id)).toBe("disabled");
      expect((await audits("user.disable"))[0]!.change_summary).toMatchObject({ wasAdmin: true, heldSuper: true });
    });

    it("refuses the default admin (409 default_admin_protected), even for a super actor", async () => {
      const owner = await access.defaultAdmin();
      const superActor = await access.superAdmin();
      expect(await failure(disable(owner.id, "Not allowed", { userId: superActor.id, isSuper: true }))).toMatchObject({ statusCode: 409, data: { code: "default_admin_protected" } });
      expect(await statusOf(owner.id)).toBe("active");
      expect(await audits()).toEqual([]);
    });

    it("refuses one's own account (403 own_account) and changes nothing", async () => {
      const token = await session(actorId);
      expect(await failure(disable(actorId))).toMatchObject({ statusCode: 403, data: { code: "own_account" } });
      expect(await statusOf(actorId)).toBe("active");
      expect(await alive(token)).toBe(true);
      expect(await audits()).toEqual([]);
    });

    it("refuses a super account for a non-super actor (403 super_required) and changes nothing", async () => {
      const target = await access.superAdmin();
      const token = await session(target.id);
      const bindingId = await binding(target.id);
      expect(await failure(disable(target.id))).toMatchObject({ statusCode: 403, data: { code: "super_required" } });
      expect(await statusOf(target.id)).toBe("active");
      expect(await alive(token)).toBe(true);
      expect((await fx.q("SELECT status FROM admin_telegram_bindings WHERE id = $1", [bindingId]))[0]!.status).toBe("active");
      expect(await audits()).toEqual([]);
    });

    it("refuses an account that is already disabled (409 invalid_transition)", async () => {
      const target = await access.user({ status: "disabled" });
      expect(await failure(disable(target.id))).toMatchObject({ statusCode: 409, data: { code: "invalid_transition" } });
      expect(await audits()).toEqual([]);
    });

    it("answers 404 for an unknown account", async () => {
      expect(await failure(disable(ZERO))).toMatchObject({ statusCode: 404, data: { code: "not_found" } });
    });

    it("requires a reason of 3 to 500 characters at the schema", () => {
      expect(userReasonBodySchema.safeParse({ reason: "  ab  " }).success).toBe(false);
      expect(userReasonBodySchema.safeParse({ reason: "abc" }).success).toBe(true);
      expect(userReasonBodySchema.safeParse({ reason: "x".repeat(500) }).success).toBe(true);
      expect(userReasonBodySchema.safeParse({ reason: "x".repeat(501) }).success).toBe(false);
      expect(userReasonBodySchema.safeParse({}).success).toBe(false);
    });
  });

  describe("re-enabling", () => {
    it("sets the account active, restores no session, and audits user.enable with the reason", async () => {
      const target = await access.user();
      const token = await session(target.id);
      await disable(target.id);
      const result = await enable(target.id, "  Resolved with the customer ");
      expect(result).toMatchObject({ status: "active", activeSessionCount: 0 });
      expect(await statusOf(target.id)).toBe("active");
      expect(await alive(token)).toBe(false);
      const [event, ...rest] = await audits("user.enable");
      expect(rest).toEqual([]);
      expect(event).toMatchObject({ actor_user_id: actorId, entity_type: "user", entity_id: target.id, outcome: "success", reason: "Resolved with the customer", change_summary: { userId: target.id } });
    });

    it("keeps the Telegram binding invalidated and gives an admin access back through the kept roles", async () => {
      const role = await access.role({ name: "Support", permissions: ["view-users"] });
      const target = await access.admin({ roles: [role.id] });
      const bindingId = await binding(target.id);
      await disable(target.id);
      expect(await alive(await session(target.id))).toBe(false); // disabled: no session resolves
      await enable(target.id);
      expect((await fx.q("SELECT status FROM admin_telegram_bindings WHERE id = $1", [bindingId]))[0]!.status).toBe("invalidated");
      expect((await fx.q("SELECT 1 FROM admin_telegram_bindings WHERE admin_user_id = $1 AND status = 'active'", [target.id])).length).toBe(0);
      // Signing in again: a fresh session resolves and is an admin with the role's permissions.
      const fresh = await resolveSession(await session(target.id), { db: fx.db, now: () => new Date() });
      expect(fresh).toMatchObject({ isAdmin: true, permissions: ["view-users"] });
      expect((await audits("user.enable"))[0]!.change_summary).toBeTruthy();
    });

    it("refuses an active account (409 invalid_transition), the default admin, oneself, and a super account for a non-super actor", async () => {
      const active = await access.user();
      expect(await failure(enable(active.id))).toMatchObject({ statusCode: 409, data: { code: "invalid_transition" } });
      const owner = await access.defaultAdmin();
      expect(await failure(enable(owner.id))).toMatchObject({ statusCode: 409, data: { code: "default_admin_protected" } });
      await fx.q("UPDATE users SET status = 'disabled' WHERE id = $1", [actorId]);
      expect(await failure(enable(actorId))).toMatchObject({ statusCode: 403, data: { code: "own_account" } });
      const target = await access.superAdmin({ status: "disabled" });
      expect(await failure(enable(target.id))).toMatchObject({ statusCode: 403, data: { code: "super_required" } });
      expect(await statusOf(target.id)).toBe("disabled");
      const superActor = await access.superAdmin();
      await enable(target.id, "Back", { userId: superActor.id, isSuper: true });
      expect(await statusOf(target.id)).toBe("active");
    });

    it("answers 404 for an unknown account", async () => {
      expect(await failure(enable(ZERO))).toMatchObject({ statusCode: 404, data: { code: "not_found" } });
    });
  });

  describe("concurrency", () => {
    it("two admins disabling the same account at once: one succeeds, the other is an invalid transition, one audit event", async () => {
      const target = await access.user();
      await session(target.id);
      const second = await access.admin({ permissions: ["disable-users"] });
      const results = await Promise.all([disable(target.id), disable(target.id, "Second admin", { userId: second.id, isSuper: false })].map((p) => failure(p)));
      expect(results.filter((r) => r === null)).toHaveLength(1);
      expect(results.find((r) => r !== null)).toMatchObject({ statusCode: 409, data: { code: "invalid_transition" } });
      expect(await audits("user.disable")).toHaveLength(1);
    });

    it("a rolled-back action leaves no half-written state", async () => {
      const target = await access.user();
      const token = await session(target.id);
      // An unknown actor id breaks the audit insert's foreign key after the status change was written.
      const broken = { userId: randomUUID(), isSuper: false };
      expect(await failure(disable(target.id, "Reason here", broken))).not.toBeNull();
      expect(await statusOf(target.id)).toBe("active");
      expect(await alive(token)).toBe(true);
    });
  });
});
