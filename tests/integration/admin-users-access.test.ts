// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PERMISSION_KEYS, type PermissionKey } from "../../shared/constants/permissions";
import { userCreateSchema, userReasonBodySchema, userRolesSchema } from "../../shared/schemas/admin-users";
import { createUser, demoteUser, setUserRoles } from "../../server/services/admin-user-access.service";
import { deleteRole } from "../../server/services/admin-roles.service";
import { authorizePermission, authorizeUser } from "../../server/services/authorization";
import { resolveSession } from "../../server/services/session.service";
import { createAccessFactory } from "../fixtures/access-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the access API (admin-users spec): creating shoppers and admins,
// promoting, editing roles and demoting, under the own-account, super and default-admin rules; role
// and session effects; audit contents; and the locks that keep a role delete and an assignment apart.
const ZERO = "00000000-0000-4000-8000-000000000000";
const ALL_KEYS: PermissionKey[] = ["create-users", "promote-admins", "manage-roles", "demote-admins"];

dbSuite("admin users access API", () => {
  const fx = useCatalogFixtures();
  const access = createAccessFactory(fx.q);
  let actorId: string;
  const actorOf = (userId: string, keys: readonly string[] = ALL_KEYS, isSuper = false) => ({ userId, isSuper, has: (key: PermissionKey) => keys.includes(key) });
  let actor: ReturnType<typeof actorOf>;
  const deps = () => ({ db: fx.db });
  const ctxFor = (who: { userId: string }) => ({ actorUserId: who.userId, correlationId: "req-1" });
  const failure = async (promise: Promise<unknown>) =>
    (await promise.then(() => null, (error: unknown) => error)) as { statusCode: number; data: { code: string; userId?: string; fieldErrors?: Record<string, string[]> } } | null;
  // Handlers parse the body first; the helpers do the same.
  const create = (body: Record<string, unknown>, who = actor) => createUser(deps(), who, ctxFor(who), userCreateSchema.parse(body));
  const setRoles = (id: string, roleIds: string[], who = actor) => setUserRoles(deps(), who, ctxFor(who), id, userRolesSchema.parse({ roleIds }).roleIds);
  const demote = (id: string, reason = "Left the team", who = actor) => demoteUser(deps(), who, ctxFor(who), id, userReasonBodySchema.parse({ reason }).reason);
  const audits = (action?: string) => fx.q(`SELECT * FROM admin_audit_events ${action ? "WHERE action = $1" : ""} ORDER BY created_at, id`, action ? [action] : []);
  const rolesOf = async (userId: string) => (await fx.q("SELECT role_id FROM user_roles WHERE user_id = $1 ORDER BY role_id", [userId])).map((r) => r.role_id as string).sort();
  let tokens = 0;
  const session = async (userId: string) => {
    tokens += 1;
    const tokenHash = tokens.toString(16).padStart(64, "0");
    await fx.q("INSERT INTO auth_sessions (user_id, token_hash, last_seen_at, idle_expires_at, absolute_expires_at) VALUES ($1,$2,now(),now() + interval '1 hour',now() + interval '1 day')", [userId, tokenHash]);
    return tokenHash;
  };
  const resolve = (tokenHash: string) => resolveSession(tokenHash, { db: fx.db, now: () => new Date() });
  const binding = (adminUserId: string) =>
    fx.q("INSERT INTO admin_telegram_bindings (admin_user_id, telegram_user_id, chat_id, phone_e164) VALUES ($1, $2, $2, '+989120000000') RETURNING id", [adminUserId, Math.floor(Math.random() * 1_000_000_000)]).then((rows) => rows[0]!.id as string);

  beforeEach(async () => {
    for (const key of PERMISSION_KEYS) await fx.q("INSERT INTO permissions (key) VALUES ($1) ON CONFLICT DO NOTHING", [key]);
    actorId = (await access.admin({ permissions: ALL_KEYS })).id;
    actor = actorOf(actorId);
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

  describe("creating", () => {
    it("creates a shopper from a phone in any digit script: no names, no roles, never verified, nothing sent", async () => {
      const created = await create({ phone: "۰۹۱۲ ۳۴۵ ۶۷۸۹" });
      expect(created).toMatchObject({ phoneE164: "+989123456789", givenName: null, familyName: null, status: "active", isAdmin: false, roles: [], lastActiveAt: null, activeSessionCount: 0 });
      expect((await fx.q("SELECT phone_verified_at FROM users WHERE id = $1", [created.id]))[0]!.phone_verified_at).toBeNull();
      expect(await fx.q("SELECT 1 FROM otp_challenges")).toEqual([]);
      expect(await fx.q("SELECT 1 FROM otp_send_events")).toEqual([]);
      const [event, ...rest] = await audits("user.create");
      expect(rest).toEqual([]);
      expect(event).toMatchObject({ actor_user_id: actorId, entity_type: "user", entity_id: created.id, outcome: "success", correlation_id: "req-1", change_summary: { userId: created.id, names: "absent" } });
      expect(JSON.stringify(event)).not.toContain("989123456789");
    });

    it("keeps trimmed names when both are given and audits names as present, never their values", async () => {
      const created = await create({ phone: "09123456789", givenName: "  Mina ", familyName: "Rad" });
      expect(created).toMatchObject({ givenName: "Mina", familyName: "Rad" });
      const [event] = await audits("user.create");
      expect(event!.change_summary).toEqual({ userId: created.id, names: "present" });
    });

    it("creates an admin with its roles in one step, recording who assigned them", async () => {
      const support = await access.role({ name: "Support", permissions: ["view-users"] });
      const finance = await access.role({ name: "Finance", permissions: ["view-wallets"] });
      const created = await create({ phone: "09123456789", roleIds: [support.id, finance.id, support.id] });
      expect(created).toMatchObject({ isAdmin: true, roles: [{ name: "Finance" }, { name: "Support" }] });
      expect(await rolesOf(created.id)).toEqual([support.id, finance.id].sort());
      expect((await fx.q("SELECT DISTINCT assigned_by FROM user_roles WHERE user_id = $1", [created.id])).map((r) => r.assigned_by)).toEqual([actorId]);
      const [event] = await audits("user.create");
      expect((event!.change_summary as { roles: string[] }).roles.slice().sort()).toEqual([support.id, finance.id].sort());
    });

    it("an existing phone is 409 phone_in_use with that account's id, and nothing is written", async () => {
      const existing = await access.user({ phone: "+989123456789" });
      expect(await failure(create({ phone: "0912 345 6789" }))).toMatchObject({ statusCode: 409, data: { code: "phone_in_use", userId: existing.id, fieldErrors: { phone: ["phone_in_use"] } } });
      expect(await fx.q("SELECT 1 FROM users WHERE phone_e164 = '+989123456789'")).toHaveLength(1);
      expect(await audits("user.create")).toEqual([]);
    });

    it("two creations of one phone at once: one account, the other is phone_in_use", async () => {
      const results = await Promise.all([create({ phone: "09123456789" }), create({ phone: "09123456789" })].map((p) => failure(p)));
      expect(results.filter((r) => r === null)).toHaveLength(1);
      expect(results.find((r) => r !== null)).toMatchObject({ statusCode: 409, data: { code: "phone_in_use" } });
      expect(await fx.q("SELECT 1 FROM users WHERE phone_e164 = '+989123456789'")).toHaveLength(1);
    });

    it("needs promote-admins and manage-roles together with create-users to give roles", async () => {
      const role = await access.role({ name: "Support", permissions: ["view-users"] });
      for (const keys of [["create-users"], ["create-users", "promote-admins"], ["create-users", "manage-roles"]]) {
        expect(await failure(create({ phone: "09123456789", roleIds: [role.id] }, actorOf(actorId, keys)))).toMatchObject({ statusCode: 403, data: { code: "forbidden" } });
      }
      expect(await fx.q("SELECT 1 FROM users WHERE phone_e164 = '+989123456789'")).toEqual([]);
      // create-users alone is enough for a shopper, and an empty list is a shopper.
      await create({ phone: "09123456789", roleIds: [] }, actorOf(actorId, ["create-users"]));
      expect(await rolesOf((await fx.q("SELECT id FROM users WHERE phone_e164 = '+989123456789'"))[0]!.id as string)).toEqual([]);
    });

    it("gives super only through a super actor", async () => {
      const superRole = await access.superRole();
      expect(await failure(create({ phone: "09123456789", roleIds: [superRole.id] }))).toMatchObject({ statusCode: 403, data: { code: "super_required" } });
      expect(await fx.q("SELECT 1 FROM users WHERE phone_e164 = '+989123456789'")).toEqual([]);
      const created = await create({ phone: "09123456789", roleIds: [superRole.id] }, actorOf(actorId, ALL_KEYS, true));
      expect(created.roles).toMatchObject([{ isSuper: true }]);
    });

    it("an unknown role is validation_failed and creates nothing", async () => {
      expect(await failure(create({ phone: "09123456789", roleIds: [ZERO] }))).toMatchObject({ statusCode: 400, data: { code: "validation_failed", fieldErrors: { roleIds: ["unknown"] } } });
      expect(await fx.q("SELECT 1 FROM users WHERE phone_e164 = '+989123456789'")).toEqual([]);
    });

    it("validates the body: an Iranian mobile, both names or neither, known keys only", () => {
      expect(userCreateSchema.safeParse({ phone: "12345" }).success).toBe(false);
      expect(userCreateSchema.safeParse({ phone: "09123456789", givenName: "Mina" }).success).toBe(false);
      expect(userCreateSchema.safeParse({ phone: "09123456789", familyName: "Rad" }).success).toBe(false);
      expect(userCreateSchema.safeParse({ phone: "09123456789", givenName: "", familyName: "Rad" }).success).toBe(false);
      expect(userCreateSchema.safeParse({ phone: "09123456789", roleIds: ["nope"] }).success).toBe(false);
      expect(userCreateSchema.safeParse({ phone: "09123456789", status: "disabled" }).success).toBe(false);
      expect(userCreateSchema.safeParse({ phone: "09123456789", givenName: "Mina", familyName: "Rad", roleIds: [] }).success).toBe(true);
    });
  });

  describe("promoting", () => {
    it("promotes a shopper with their roles and audits user.promote; no session is revoked", async () => {
      const role = await access.role({ name: "Support", permissions: ["view-users"] });
      const shopper = await access.user();
      const token = await session(shopper.id);
      const result = await setRoles(shopper.id, [role.id]);
      expect(result).toMatchObject({ isAdmin: true, roles: [{ id: role.id }] });
      expect(await rolesOf(shopper.id)).toEqual([role.id]);
      expect(await resolve(token)).toMatchObject({ isAdmin: true, permissions: ["view-users"] });
      const [event, ...rest] = await audits("user.promote");
      expect(rest).toEqual([]);
      expect(event).toMatchObject({ actor_user_id: actorId, entity_type: "user", entity_id: shopper.id, correlation_id: "req-1", change_summary: { roles: [role.id] } });
    });

    it("needs promote-admins as well as manage-roles", async () => {
      const role = await access.role({ name: "Support" });
      const shopper = await access.user();
      expect(await failure(setRoles(shopper.id, [role.id], actorOf(actorId, ["manage-roles"])))).toMatchObject({ statusCode: 403, data: { code: "forbidden" } });
      expect(await rolesOf(shopper.id)).toEqual([]);
    });

    it("refuses a disabled account (409 account_disabled)", async () => {
      const role = await access.role({ name: "Support" });
      const shopper = await access.user({ status: "disabled" });
      expect(await failure(setRoles(shopper.id, [role.id]))).toMatchObject({ statusCode: 409, data: { code: "account_disabled" } });
      expect(await rolesOf(shopper.id)).toEqual([]);
    });

    it("needs at least one role for a shopper", async () => {
      const shopper = await access.user();
      expect(await failure(setRoles(shopper.id, []))).toMatchObject({ statusCode: 400, data: { code: "validation_failed", fieldErrors: { roleIds: ["required"] } } });
    });

    it("gives super only through a super actor", async () => {
      const superRole = await access.superRole();
      const shopper = await access.user();
      expect(await failure(setRoles(shopper.id, [superRole.id]))).toMatchObject({ statusCode: 403, data: { code: "super_required" } });
      expect(await rolesOf(shopper.id)).toEqual([]);
      await setRoles(shopper.id, [superRole.id], actorOf(actorId, ALL_KEYS, true));
      expect(await rolesOf(shopper.id)).toEqual([superRole.id]);
    });
  });

  describe("editing roles", () => {
    it("adds and removes roles, audits user.roles with the difference, revokes nothing, and applies on the next request", async () => {
      const support = await access.role({ name: "Support", permissions: ["view-users"] });
      const finance = await access.role({ name: "Finance", permissions: ["view-wallets"] });
      const target = await access.admin({ roles: [support.id] });
      const token = await session(target.id);
      expect(await resolve(token)).toMatchObject({ permissions: ["view-users"] });
      const result = await setRoles(target.id, [finance.id]);
      expect(result.roles.map((r) => r.id)).toEqual([finance.id]);
      expect(await rolesOf(target.id)).toEqual([finance.id]);
      // The session lives, and its next resolution carries the new permissions.
      const next = await resolve(token);
      expect(next).toMatchObject({ isAdmin: true, permissions: ["view-wallets"] });
      expect((await fx.q("SELECT 1 FROM auth_sessions WHERE user_id = $1 AND revoked_at IS NOT NULL", [target.id]))).toEqual([]);
      const [event, ...rest] = await audits("user.roles");
      expect(rest).toEqual([]);
      expect(event).toMatchObject({ entity_id: target.id, change_summary: { added: [finance.id], removed: [support.id] } });
      expect(await audits("user.promote")).toEqual([]);
    });

    it("a save that changes nothing writes no audit event", async () => {
      const support = await access.role({ name: "Support" });
      const target = await access.admin({ roles: [support.id] });
      await setRoles(target.id, [support.id]);
      expect(await audits()).toEqual([]);
    });

    it("refuses an empty set (422 last_role): demote instead", async () => {
      const support = await access.role({ name: "Support" });
      const target = await access.admin({ roles: [support.id] });
      expect(await failure(setRoles(target.id, []))).toMatchObject({ statusCode: 422, data: { code: "last_role" } });
      expect(await rolesOf(target.id)).toEqual([support.id]);
    });

    it("refuses one's own account (403 own_account), which blocks self-escalation", async () => {
      const superRole = await access.superRole();
      expect(await failure(setRoles(actorId, [superRole.id], actorOf(actorId, ALL_KEYS, true)))).toMatchObject({ statusCode: 403, data: { code: "own_account" } });
    });

    it("any change to a super account needs a super actor; granting super does too", async () => {
      const superRole = await access.superRole();
      const support = await access.role({ name: "Support" });
      const other = await access.role({ name: "Other" });
      const superAdmin = await access.superAdmin();
      expect(await failure(setRoles(superAdmin.id, [superRole.id, support.id]))).toMatchObject({ statusCode: 403, data: { code: "super_required" } });
      const admin = await access.admin({ roles: [support.id] });
      expect(await failure(setRoles(admin.id, [support.id, superRole.id]))).toMatchObject({ statusCode: 403, data: { code: "super_required" } });
      const superActor = actorOf(actorId, ALL_KEYS, true);
      await setRoles(admin.id, [support.id, superRole.id], superActor);
      await setRoles(admin.id, [other.id, superRole.id], superActor);
      expect(await rolesOf(admin.id)).toEqual([other.id, superRole.id].sort());
    });

    it("lets a non-super actor assign a role holding permissions they lack, and audits it", async () => {
      const strong = await access.role({ name: "Strong", permissions: ["issue-refunds", "adjust-wallets"] });
      const target = await access.admin({ permissions: [] });
      const before = await rolesOf(target.id);
      await setRoles(target.id, [...before, strong.id]);
      expect((await audits("user.roles")).length).toBe(1);
    });

    it("the default admin keeps super (409 default_admin_protected) but may gain roles", async () => {
      const superRole = await access.superRole();
      const support = await access.role({ name: "Support" });
      const owner = await access.defaultAdmin();
      const superActor = actorOf(actorId, ALL_KEYS, true);
      expect(await failure(setRoles(owner.id, [support.id], superActor))).toMatchObject({ statusCode: 409, data: { code: "default_admin_protected" } });
      expect(await rolesOf(owner.id)).toEqual([superRole.id]);
      await setRoles(owner.id, [superRole.id, support.id], superActor);
      expect(await rolesOf(owner.id)).toEqual([superRole.id, support.id].sort());
    });

    it("an unknown role is validation_failed and nothing changes", async () => {
      const support = await access.role({ name: "Support" });
      const target = await access.admin({ roles: [support.id] });
      expect(await failure(setRoles(target.id, [support.id, ZERO]))).toMatchObject({ statusCode: 400, data: { code: "validation_failed", fieldErrors: { roleIds: ["unknown"] } } });
      expect(await rolesOf(target.id)).toEqual([support.id]);
    });

    it("answers 404 for an unknown account", async () => {
      const support = await access.role({ name: "Support" });
      expect(await failure(setRoles(ZERO, [support.id]))).toMatchObject({ statusCode: 404, data: { code: "not_found" } });
    });
  });

  describe("demoting", () => {
    it("removes every role, revokes every session, invalidates Telegram, and audits user.demote", async () => {
      const support = await access.role({ name: "Support", permissions: ["view-users"] });
      const finance = await access.role({ name: "Finance", permissions: ["view-wallets"] });
      const target = await access.admin({ roles: [support.id, finance.id] });
      const [one, two] = [await session(target.id), await session(target.id)];
      const bystander = await session(actorId);
      const bindingId = await binding(target.id);
      const result = await demote(target.id, "  Left the team ");
      expect(result).toMatchObject({ id: target.id, isAdmin: false, roles: [], status: "active", activeSessionCount: 0 });
      expect(await rolesOf(target.id)).toEqual([]);
      expect([await resolve(one), await resolve(two)]).toEqual([null, null]);
      expect(await resolve(bystander)).not.toBeNull();
      expect((await fx.q("SELECT status, ended_reason FROM admin_telegram_bindings WHERE id = $1", [bindingId]))[0]).toEqual({ status: "invalidated", ended_reason: "admin_demoted" });
      expect(await audits("telegram-binding.invalidate")).toMatchObject([{ actor_user_id: actorId, entity_id: bindingId, change_summary: { reason: "admin_demoted" } }]);
      const [event, ...rest] = await audits("user.demote");
      expect(rest).toEqual([]);
      expect(event).toMatchObject({ actor_user_id: actorId, entity_type: "user", entity_id: target.id, reason: "Left the team", correlation_id: "req-1" });
      expect((event!.change_summary as { removedRoles: string[]; sessionsRevoked: number }).sessionsRevoked).toBe(2);
      expect((event!.change_summary as { removedRoles: string[] }).removedRoles.slice().sort()).toEqual([support.id, finance.id].sort());
    });

    it("a demoted admin's next admin call is 401, not 403", async () => {
      const support = await access.role({ name: "Support", permissions: ["view-users"] });
      const target = await access.admin({ roles: [support.id] });
      const token = await session(target.id);
      expect(authorizePermission(await resolve(token), "view-users")).toMatchObject({ userId: target.id });
      await demote(target.id);
      const outcome = await (async () => {
        try {
          authorizeUser(await resolve(token));
          return null;
        } catch (error) {
          return error as { statusCode: number; data: { code: string } };
        }
      })();
      expect(outcome).toMatchObject({ statusCode: 401, data: { code: "unauthenticated" } });
      // They can sign in again, as a shopper: the account itself is intact.
      expect(await resolve(await session(target.id))).toMatchObject({ isAdmin: false, permissions: [] });
    });

    it("is allowed on a disabled admin", async () => {
      const support = await access.role({ name: "Support" });
      const target = await access.admin({ roles: [support.id], status: "disabled" });
      await demote(target.id);
      expect(await rolesOf(target.id)).toEqual([]);
      expect((await fx.q("SELECT status FROM users WHERE id = $1", [target.id]))[0]!.status).toBe("disabled");
    });

    it("refuses the default admin, oneself and a super account for a non-super actor, changing nothing", async () => {
      const owner = await access.defaultAdmin();
      const superActor = actorOf(actorId, ALL_KEYS, true);
      expect(await failure(demote(owner.id, "Not allowed", superActor))).toMatchObject({ statusCode: 409, data: { code: "default_admin_protected" } });
      expect(await failure(demote(actorId, "Not allowed"))).toMatchObject({ statusCode: 403, data: { code: "own_account" } });
      const other = await access.superAdmin();
      const token = await session(other.id);
      expect(await failure(demote(other.id))).toMatchObject({ statusCode: 403, data: { code: "super_required" } });
      expect(await resolve(token)).not.toBeNull();
      expect((await rolesOf(other.id)).length).toBe(1);
      expect((await rolesOf(owner.id)).length).toBe(1);
      expect(await audits()).toEqual([]);
    });

    it("a super actor may demote a super account that is not the default admin", async () => {
      const other = await access.superAdmin();
      await demote(other.id, "Left the company", actorOf(actorId, ALL_KEYS, true));
      expect(await rolesOf(other.id)).toEqual([]);
    });

    it("refuses a shopper (409 invalid_transition) and answers 404 for an unknown account", async () => {
      const shopper = await access.user();
      expect(await failure(demote(shopper.id))).toMatchObject({ statusCode: 409, data: { code: "invalid_transition" } });
      expect(await failure(demote(ZERO))).toMatchObject({ statusCode: 404, data: { code: "not_found" } });
    });

    it("writes no telegram audit when there was no binding", async () => {
      const support = await access.role({ name: "Support" });
      const target = await access.admin({ roles: [support.id] });
      await demote(target.id);
      expect(await audits("telegram-binding.invalidate")).toEqual([]);
    });
  });

  describe("concurrency", () => {
    it("a role delete racing an assignment either fails with in_use or finds the role gone for the assignment", async () => {
      for (let round = 0; round < 6; round += 1) {
        const role = await access.role({ name: `Racing ${round}` });
        const shopper = await access.user();
        const updatedAt = ((await fx.q("SELECT updated_at FROM roles WHERE id = $1", [role.id]))[0]!.updated_at as Date).toISOString();
        const [assigned, deleted] = await Promise.all([failure(setRoles(shopper.id, [role.id])), failure(deleteRole(deps(), ctxFor(actor), role.id, updatedAt))]);
        const held = await rolesOf(shopper.id);
        const exists = (await fx.q("SELECT 1 FROM roles WHERE id = $1", [role.id])).length === 1;
        if (assigned === null) {
          // Assigned: the delete lost, with the member count.
          expect(held).toEqual([role.id]);
          expect(exists).toBe(true);
          expect(deleted).toMatchObject({ statusCode: 409, data: { code: "in_use" } });
        } else {
          // The role was deleted first: the assignment found it gone, and nobody holds a missing role.
          expect(assigned).toMatchObject({ statusCode: 400, data: { code: "validation_failed" } });
          expect(deleted).toBeNull();
          expect(held).toEqual([]);
          expect(exists).toBe(false);
        }
      }
    });

    it("two admins changing one account's roles at once leave exactly one of the two sets", async () => {
      const a = await access.role({ name: "A" });
      const b = await access.role({ name: "B" });
      const second = await access.admin({ permissions: ALL_KEYS });
      const target = await access.admin({ roles: [(await access.role({ name: "Start" })).id] });
      await Promise.all([setRoles(target.id, [a.id]), setRoles(target.id, [b.id], actorOf(second.id))]);
      const held = await rolesOf(target.id);
      expect([[a.id], [b.id]]).toContainEqual(held);
      expect((await audits("user.roles")).length).toBe(2);
    });

    it("a rolled-back action leaves no half-written state", async () => {
      const role = await access.role({ name: "Support" });
      const shopper = await access.user();
      // An unknown actor id breaks the audit insert's foreign key after the roles were written.
      expect(await failure(setRoles(shopper.id, [role.id], actorOf("11111111-1111-4111-8111-111111111111")))).not.toBeNull();
      expect(await rolesOf(shopper.id)).toEqual([]);
    });
  });
});
