// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { classifyUserSearch, getAdminUser, listAdminUsers } from "../../server/services/admin-users.service";
import { userListQuerySchema } from "../../shared/schemas/admin-users";
import { createAccessFactory } from "../fixtures/access-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the admin Users reads (admin-users spec): every account in one list,
// newest first, phone and name search, the type, status and role filters, the item shape, last active,
// the active-session count, and that a read writes nothing.
const ZERO = "00000000-0000-4000-8000-000000000000";
const at = (day: number, minute = 0) => new Date(Date.UTC(2026, 0, day, 12, minute));

dbSuite("admin users reads", () => {
  const fx = useCatalogFixtures();
  const access = createAccessFactory(fx.q);
  let viewerId: string;
  const list = (query: Partial<Parameters<typeof listAdminUsers>[2]> = {}, actor = viewerId) => listAdminUsers({ db: fx.db }, actor, { page: 1, ...query });
  const ids = async (query?: Parameters<typeof list>[0]) => (await list(query)).items.map((item) => item.id);
  const names = async (query?: Parameters<typeof list>[0]) => (await list(query)).items.map((item) => item.givenName ?? item.phoneE164);
  const session = (userId: string, over: { lastSeen?: Date; revoked?: boolean; idleExpires?: Date; absoluteExpires?: Date } = {}) =>
    fx.q("INSERT INTO auth_sessions (user_id, token_hash, last_seen_at, idle_expires_at, absolute_expires_at, revoked_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)", [
      userId,
      `${userId}${Math.random()}`.replace(/[^0-9a-f]/g, "").padEnd(64, "0").slice(0, 64),
      over.lastSeen ?? new Date(),
      over.idleExpires ?? new Date(Date.now() + 600_000),
      over.absoluteExpires ?? new Date(Date.now() + 3_600_000),
      over.revoked ? new Date() : null,
      new Date(Date.now() - 2 * 3_600_000), // created long ago, so an absolute expiry in the past is still after it
    ]);

  beforeEach(async () => {
    viewerId = (await access.user({ givenName: "Viewer", createdAt: at(1) })).id;
  });
  afterEach(async () => {
    await fx.q("DELETE FROM auth_sessions");
    await fx.q("DELETE FROM user_roles");
    await fx.q("ALTER TABLE roles DISABLE TRIGGER roles_protect_super");
    await fx.q("ALTER TABLE role_permissions DISABLE TRIGGER role_permissions_protect_super");
    await fx.q("DELETE FROM roles");
    await fx.q("ALTER TABLE roles ENABLE TRIGGER roles_protect_super");
    await fx.q("ALTER TABLE role_permissions ENABLE TRIGGER role_permissions_protect_super");
  });

  describe("the list", () => {
    it("lists every account, the viewer and the default admin included, newest first with an id tie-break", async () => {
      const old = await access.user({ givenName: "Old", createdAt: at(2) });
      const fresh = await access.user({ givenName: "Fresh", createdAt: at(9) });
      const tieA = await access.user({ givenName: "TieA", createdAt: at(5) });
      const tieB = await access.user({ givenName: "TieB", createdAt: at(5) });
      const owner = await access.defaultAdmin({ givenName: "Owner", createdAt: at(3) });
      const tied = [tieA, tieB].sort((x, y) => (x.id < y.id ? 1 : -1)).map((u) => (u === tieA ? "TieA" : "TieB"));
      expect(await names()).toEqual(["Fresh", ...tied, "Owner", "Old", "Viewer"]);
      expect(await ids()).toContain(owner.id);
      expect([old.id, fresh.id]).not.toContain(viewerId);
      expect(await list()).toMatchObject({ total: 6, page: 1, pageSize: 20 });
    });

    it("pages by 20 and answers an empty page past the end with the real total", async () => {
      for (let i = 0; i < 24; i += 1) await access.user({ givenName: `U${i}`, createdAt: at(2, i) });
      expect([(await list({ page: 1 })).items.length, (await list({ page: 2 })).items.length]).toEqual([20, 5]);
      expect(await list({ page: 9 })).toMatchObject({ items: [], total: 25, page: 9 });
    });

    it("returns the item shape: names, phone, status, flags, isSelf, roles with the super flag, joined and last active", async () => {
      const superRole = await access.superRole();
      const support = await access.role({ name: "Support", permissions: ["view-users"] });
      const finance = await access.role({ name: "finance", permissions: ["view-wallets"] });
      const admin = await access.admin({ roles: [support.id, finance.id, superRole.id], givenName: "Mina", familyName: "Admin", createdAt: at(7) });
      await access.assign(viewerId, support.id);
      await session(admin.id, { lastSeen: at(8, 30) });
      const item = (await list()).items.find((row) => row.id === admin.id)!;
      expect(item).toEqual({
        id: admin.id, givenName: "Mina", familyName: "Admin", phoneE164: admin.phone, status: "active", isAdmin: true, isDefaultAdmin: false, isSelf: false,
        roles: [{ id: superRole.id, name: "super", isSuper: true }, { id: finance.id, name: "finance", isSuper: false }, { id: support.id, name: "Support", isSuper: false }],
        createdAt: at(7).toISOString(), lastActiveAt: at(8, 30).toISOString(),
      });
      const viewer = (await list()).items.find((row) => row.id === viewerId)!;
      expect(viewer).toMatchObject({ isSelf: true, isAdmin: true, lastActiveAt: null, roles: [{ name: "Support" }] });
      // isSelf follows the viewer.
      expect((await list({}, admin.id)).items.find((row) => row.id === admin.id)!.isSelf).toBe(true);
    });

    it("reports a shopper as not an admin, with no roles, and the default admin flag", async () => {
      const shopper = await access.user({ givenName: "Shopper" });
      const owner = await access.defaultAdmin();
      const items = (await list()).items;
      expect(items.find((r) => r.id === shopper.id)).toMatchObject({ isAdmin: false, isDefaultAdmin: false, roles: [] });
      expect(items.find((r) => r.id === owner.id)).toMatchObject({ isAdmin: true, isDefaultAdmin: true });
    });

    it("takes last active from the latest session of any state, and null when the account never signed in", async () => {
      const user = await access.user({ givenName: "Seen" });
      await session(user.id, { lastSeen: at(3) });
      await session(user.id, { lastSeen: at(6), revoked: true });
      await session(user.id, { lastSeen: at(4), idleExpires: new Date(Date.now() - 1000) });
      const never = await access.user({ givenName: "Never" });
      const items = (await list()).items;
      expect(items.find((r) => r.id === user.id)!.lastActiveAt).toBe(at(6).toISOString());
      expect(items.find((r) => r.id === never.id)!.lastActiveAt).toBeNull();
    });
  });

  describe("search", () => {
    it("treats an Iranian mobile as an exact phone match, in any digit script, form or with spaces", async () => {
      const target = await access.user({ givenName: "Target" });
      await access.user({ givenName: "Other" });
      const local = `0${target.phone.slice(3)}`;
      for (const q of [target.phone, local, local.slice(1), local.replace(/\d/g, (d) => String.fromCharCode(0x06f0 + Number(d))), `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`]) {
        expect(await names({ q }), q).toEqual(["Target"]);
      }
      expect(await names({ q: "09129999999" })).toEqual([]);
      expect(await names({ q: local.slice(0, 8) })).toEqual([]); // a partial number is not a match
    });

    it("finds a disabled account and the default admin by phone", async () => {
      const off = await access.user({ givenName: "Off", status: "disabled" });
      const owner = await access.defaultAdmin({ givenName: "Owner" });
      expect(await ids({ q: off.phone })).toEqual([off.id]);
      expect(await ids({ q: owner.phone })).toEqual([owner.id]);
    });

    it("matches names by contains, normalized, with Yeh and Kaf variants and Persian digits, across given and family", async () => {
      await access.user({ givenName: "علی", familyName: "رضایی" });
      await access.user({ givenName: "کامران", familyName: "Smith 12" });
      await access.user({ givenName: "Zed" });
      expect(await names({ q: "رضائي" })).toEqual(["علی"]);
      expect(await names({ q: "علی رضایی" })).toEqual(["علی"]);
      expect(await names({ q: "كامران" })).toEqual(["کامران"]);
      expect(await names({ q: "smith ۱۲" })).toEqual(["کامران"]);
      expect(await names({ q: "SMITH" })).toEqual(["کامران"]);
      expect(await names({ q: "nobody" })).toEqual([]);
    });

    it("matches an account stored with Arabic letters from a Persian query, and treats % and _ literally", async () => {
      await access.user({ givenName: "كريم", familyName: "عليزاده" });
      await access.user({ givenName: "100% Real" });
      expect(await names({ q: "کریم" })).toEqual(["كريم"]);
      expect(await names({ q: "%" })).toEqual(["100% Real"]);
      expect(await names({ q: "_" })).toEqual([]);
    });

    it("classifies the search text", () => {
      expect(classifyUserSearch(undefined)).toEqual({});
      expect(classifyUserSearch("09121234567")).toEqual({ phoneE164: "+989121234567" });
      expect(classifyUserSearch("رضائي")).toEqual({ namePattern: "%رضایی%" });
    });
  });

  describe("filters", () => {
    it("filters by type: shoppers hold no role, admins hold at least one", async () => {
      await access.user({ givenName: "Shopper" });
      await access.admin({ givenName: "Admin", permissions: ["view-users"] });
      expect((await names({ type: "shopper" })).sort()).toEqual(["Shopper", "Viewer"]); // the viewer holds no role here
      expect((await names({ type: "admin" })).sort()).toEqual(["Admin"]);
    });

    it("filters by status", async () => {
      await access.user({ givenName: "On" });
      await access.user({ givenName: "Off", status: "disabled" });
      expect(await names({ status: "disabled" })).toEqual(["Off"]);
      expect((await names({ status: "active" })).sort()).toEqual(["On", "Viewer"]);
    });

    it("filters by role, which implies admins, and holds a disabled admin too", async () => {
      const support = await access.role({ name: "Support" });
      const other = await access.role({ name: "Other" });
      await access.admin({ givenName: "A", roles: [support.id] });
      await access.admin({ givenName: "B", roles: [support.id, other.id], status: "disabled" });
      await access.admin({ givenName: "C", roles: [other.id] });
      await access.user({ givenName: "Shopper" });
      expect((await names({ role: support.id })).sort()).toEqual(["A", "B"]);
      expect(await names({ role: other.id, type: "shopper" })).toEqual([]);
      expect(await names({ role: ZERO })).toEqual([]);
    });

    it("combines filters with the search and each other", async () => {
      const support = await access.role({ name: "Support" });
      await access.admin({ givenName: "Nia", roles: [support.id] });
      await access.admin({ givenName: "Nima", roles: [support.id], status: "disabled" });
      await access.user({ givenName: "Nina" });
      expect(await names({ q: "ni", type: "admin", status: "active" })).toEqual(["Nia"]);
      expect((await names({ q: "ni", type: "shopper" }))).toEqual(["Nina"]);
      expect((await list({ role: support.id, status: "disabled" })).total).toBe(1);
    });

    it("validates the query: unknown type or status and a malformed role are 400s", () => {
      expect(userListQuerySchema.parse({ type: "admin", status: "disabled" })).toMatchObject({ type: "admin", status: "disabled", page: 1 });
      for (const bad of [{ type: "owner" }, { status: "banned" }, { role: "not-an-id" }, { type: "" }]) expect(userListQuerySchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    });
  });

  describe("one user", () => {
    it("adds the active-session count: revoked and expired sessions do not count", async () => {
      const user = await access.user({ givenName: "Busy" });
      await session(user.id);
      await session(user.id);
      await session(user.id, { revoked: true });
      await session(user.id, { idleExpires: new Date(Date.now() - 1000) });
      await session(user.id, { absoluteExpires: new Date(Date.now() - 1000) });
      const detail = await getAdminUser({ db: fx.db }, viewerId, user.id);
      expect(detail).toMatchObject({ id: user.id, givenName: "Busy", activeSessionCount: 2, roles: [] });
      expect((await getAdminUser({ db: fx.db }, viewerId, (await access.user()).id)).activeSessionCount).toBe(0);
    });

    it("returns the same item as the list, with the roles of an admin, and isSelf for the viewer", async () => {
      const support = await access.role({ name: "Support" });
      const admin = await access.admin({ roles: [support.id], givenName: "Mina" });
      const detail = await getAdminUser({ db: fx.db }, admin.id, admin.id);
      const row = (await list({ q: admin.phone })).items[0]!;
      expect(detail).toMatchObject({ ...row, isSelf: true, activeSessionCount: 0 });
    });

    it("answers 404 not_found for an unknown id", async () => {
      await expect(getAdminUser({ db: fx.db }, viewerId, ZERO)).rejects.toMatchObject({ statusCode: 404, data: { code: "not_found" } });
    });
  });

  it("reads write nothing: no audit event, no session touched, no row changed", async () => {
    const user = await access.user({ givenName: "Quiet" });
    await session(user.id, { lastSeen: at(3) });
    const snapshot = async () => JSON.stringify([await fx.q("SELECT * FROM users ORDER BY id"), await fx.q("SELECT * FROM auth_sessions ORDER BY id"), await fx.q("SELECT id FROM admin_audit_events")]);
    const before = await snapshot();
    await list();
    await list({ q: user.phone });
    await list({ type: "admin" });
    await getAdminUser({ db: fx.db }, viewerId, user.id);
    expect(await snapshot()).toBe(before);
  });
});
