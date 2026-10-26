// @vitest-environment node
import { expect, it } from "vitest";
import { PERMISSION_KEYS, type PermissionKey } from "../../shared/constants/permissions";
import { discountCreateSchema } from "../../shared/schemas/admin-discounts";
import { roleCreateSchema, roleSaveSchema } from "../../shared/schemas/admin-roles";
import { userCreateSchema, userReasonBodySchema, userRolesSchema } from "../../shared/schemas/admin-users";
import { withPrerequisites } from "../../shared/utils/permission-prerequisites";
import { joinInstant } from "../../shared/utils/tehran-time";
import { disableAccount, enableAccount } from "../../server/services/account-access.service";
import { createDiscount, deleteDiscount, disableDiscount, listAdminDiscounts } from "../../server/services/admin-discounts.service";
import { createRole, getAdminRole, saveRole } from "../../server/services/admin-roles.service";
import { createUser, demoteUser, setUserRoles } from "../../server/services/admin-user-access.service";
import { getAdminUser, listAdminUsers } from "../../server/services/admin-users.service";
import { authorizePermission, authorizeUser, type AdminActor } from "../../server/services/authorization";
import { resolveSession } from "../../server/services/session.service";
import { createAccessFactory } from "../fixtures/access-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The acceptance walkthrough of the admin Discounts, Users and Roles effort (plan, "Acceptance
// walkthrough"), from an empty database through the real services, guards and PostgreSQL: the default
// admin builds a "Support" role (the editor's prerequisite ticks are applied, and a role missing one is
// refused), creates a shopper by phone and promotes them with Support; the new admin signs in (a real
// session resolved from the database) and sees only what Support allows; the role loses a permission and
// it disappears on their next request without ending the session; they are demoted and their next call
// is a 401; a disabled shopper is re-enabled (and signs in again, with no session restored); and a
// discount with a Tehran window is Scheduled, disabled and deleted.
dbSuite("fresh-database walkthrough (admin discounts, users and roles)", () => {
  const fx = useCatalogFixtures();
  const access = createAccessFactory(fx.q);
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string; fieldErrors?: Record<string, string[]> } }) => error);
  let tokens = 0;
  /** A sign-in: a live session row for the account, as the OTP flow leaves one. */
  const signIn = async (userId: string) => {
    tokens += 1;
    const tokenHash = tokens.toString(16).padStart(64, "0");
    await fx.q("INSERT INTO auth_sessions (user_id, token_hash, last_seen_at, idle_expires_at, absolute_expires_at) VALUES ($1,$2,now(),now() + interval '1 hour',now() + interval '1 day')", [userId, tokenHash]);
    return tokenHash;
  };
  const resolve = (tokenHash: string) => resolveSession(tokenHash, { db: fx.db, now: () => new Date() });
  /** What a handler does on each request: resolve the session from the database, then check the key. */
  const request = async (tokenHash: string, key: PermissionKey): Promise<AdminActor> => authorizePermission(await resolve(tokenHash), key);

  it("takes a Support role, a shopper, a promotion, a demotion, a re-enabled account and a Scheduled code through the admin pages' services", async () => {
    for (const key of PERMISSION_KEYS) await fx.q("INSERT INTO permissions (key) VALUES ($1) ON CONFLICT DO NOTHING", [key]);
    const defaultAdmin = await access.superAdmin({ isDefaultAdmin: true, givenName: "Dara", familyName: "Owner" });
    const ownerToken = await signIn(defaultAdmin.id);
    const owner = await request(ownerToken, "manage-roles");
    expect(owner).toMatchObject({ userId: defaultAdmin.id, isSuper: true });
    const context = { actorUserId: owner.userId, correlationId: "walkthrough" };
    const deps = { db: fx.db };

    // --- 1. A "Support" role: the editor ticks what a key needs; a role missing one is refused ----------
    const ticked = [...withPrerequisites(["adjust-wallets", "view-users", "edit-users", "moderate-reviews"])];
    expect(ticked).toContain("view-wallets"); // ticking Adjust wallets ticked View wallets
    const incomplete = ticked.filter((key) => key !== "view-wallets");
    expect(await failure(createRole(deps, context, roleCreateSchema.parse({ name: "Support", permissions: incomplete })))).toMatchObject({ statusCode: 422, data: { code: "permission_prerequisites" } });
    const support = await createRole(deps, context, roleCreateSchema.parse({ name: "Support", permissions: ticked }));
    expect(support).toMatchObject({ name: "Support", memberCount: 0 });
    expect([...support.permissions].sort()).toEqual([...ticked].sort());

    // --- 2. A shopper by phone, then promoted with Support ---------------------------------------------
    const created = await createUser(deps, owner, context, userCreateSchema.parse({ phone: "۰۹۱۲ ۳۴۵ ۶۷۸۹", givenName: "Nima", familyName: "Support" }));
    expect(created).toMatchObject({ phoneE164: "+989123456789", isAdmin: false, roles: [], lastActiveAt: null });
    expect((await listAdminUsers(deps, owner.userId, { q: "09123456789", page: 1 })).items.map((row) => row.id)).toEqual([created.id]);
    const promoted = await setUserRoles(deps, owner, context, created.id, userRolesSchema.parse({ roleIds: [support.id] }).roleIds);
    expect(promoted).toMatchObject({ isAdmin: true, roles: [{ id: support.id, name: "Support", isSuper: false }] });

    // --- 3. They sign in and see only what Support allows ----------------------------------------------
    const supportToken = await signIn(created.id);
    const session = await resolve(supportToken);
    expect(session).toMatchObject({ isAdmin: true, isSuper: false });
    expect([...session!.permissions].sort()).toEqual([...ticked].sort());
    for (const key of ["view-users", "edit-users", "moderate-reviews", "view-wallets"] as const) expect((await request(supportToken, key)).userId).toBe(created.id);
    expect(await failure(request(supportToken, "manage-discounts"))).toMatchObject({ statusCode: 403, data: { code: "forbidden" } });
    expect(await failure(request(supportToken, "manage-roles"))).toMatchObject({ statusCode: 403, data: { code: "forbidden" } });

    // --- 4. The role loses a permission: it is gone on their next request, and the session lives -------
    const before = await getAdminRole(deps, support.id);
    const reduced = ticked.filter((key) => key !== "moderate-reviews");
    await saveRole(deps, context, support.id, roleSaveSchema.parse({ name: "Support", permissions: reduced, expectedUpdatedAt: before.updatedAt }));
    expect(await failure(request(supportToken, "moderate-reviews"))).toMatchObject({ statusCode: 403, data: { code: "forbidden" } });
    expect((await request(supportToken, "view-users")).userId).toBe(created.id);
    expect((await resolve(supportToken))!.permissions).not.toContain("moderate-reviews");

    // --- 5. Demoted: the session is revoked, the next call is a 401, and the account is a shopper ------
    const demoted = await demoteUser(deps, owner, context, created.id, userReasonBodySchema.parse({ reason: "End of contract" }).reason);
    expect(demoted).toMatchObject({ isAdmin: false, roles: [], status: "active", activeSessionCount: 0 });
    expect(await resolve(supportToken)).toBeNull();
    expect(await failure(request(supportToken, "view-users"))).toMatchObject({ statusCode: 401, data: { code: "unauthenticated" } });
    expect(() => authorizeUser(null)).toThrow();
    // After signing in again they are a shopper: a session, but no admin access.
    const again = await signIn(created.id);
    expect(await resolve(again)).toMatchObject({ isAdmin: false, permissions: [] });
    expect(await failure(request(again, "view-users"))).toMatchObject({ statusCode: 403, data: { code: "forbidden" } });

    // --- 6. A disabled account is re-enabled; no session comes back -------------------------------------
    const shopper = await access.user({ givenName: "Sara", familyName: "Rad" });
    const shopperToken = await signIn(shopper.id);
    await disableAccount(shopper.id, { db: fx.db, now: () => new Date() }, { actor: owner, context, reason: "Chargeback dispute" });
    expect(await resolve(shopperToken)).toBeNull();
    expect((await getAdminUser(deps, owner.userId, shopper.id)).status).toBe("disabled");
    await enableAccount(shopper.id, deps, { actor: owner, context, reason: "Resolved with the bank" });
    expect(await getAdminUser(deps, owner.userId, shopper.id)).toMatchObject({ status: "active", activeSessionCount: 0 });
    expect(await resolve(shopperToken)).toBeNull(); // the old session stays revoked
    expect(await resolve(await signIn(shopper.id))).toMatchObject({ userId: shopper.id });

    // --- 7. A discount with a Tehran window: Scheduled, then disabled and deleted ---------------------
    const startsAt = joinInstant("2026-09-01", "00:00")!; // 00:00 Tehran = 20:30 UTC the day before
    const endsAt = joinInstant("2026-09-02", "23:59")!;
    expect(startsAt).toBe("2026-08-31T20:30:00.000Z");
    const now = () => new Date("2026-08-15T12:00:00.000Z");
    const code = await createDiscount({ ...deps, now }, context, discountCreateSchema.parse({ code: "AUTUMN", percentage: 15, startsAt, endsAt }));
    expect(code).toMatchObject({ code: "AUTUMN", status: "scheduled", used: false, usage: { paid: 0, pending: 0 } });
    expect((await listAdminDiscounts({ ...deps, now }, { page: 1, status: "scheduled" })).items.map((item) => item.code)).toEqual(["AUTUMN"]);
    const off = await disableDiscount({ ...deps, now }, context, code.id, code.updatedAt);
    expect(off).toMatchObject({ status: "disabled", enabled: false });
    expect(await failure(deleteDiscount({ ...deps, now }, context, code.id, code.updatedAt))).toMatchObject({ statusCode: 409, data: { code: "stale_version" } });
    await deleteDiscount({ ...deps, now }, context, code.id, off.updatedAt);
    expect((await listAdminDiscounts({ ...deps, now }, { page: 1 })).items).toEqual([]);

    // --- The audit trail names every step, with reasons where asked, and no secrets ---------------------
    const actions = (await fx.q("SELECT action FROM admin_audit_events ORDER BY created_at, id")).map((row) => row.action as string);
    expect(actions).toEqual([
      "role.create", "user.create", "user.promote", "role.update", "user.demote", "user.disable", "user.enable", "discount.create", "discount.disable", "discount.delete",
    ]);
    expect((await fx.q("SELECT reason FROM admin_audit_events WHERE action IN ('user.demote','user.disable','user.enable') ORDER BY created_at, id")).map((row) => row.reason)).toEqual([
      "End of contract", "Chargeback dispute", "Resolved with the bank",
    ]);
  }, 60_000);
});
