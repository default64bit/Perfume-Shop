// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as repository from "../../server/repositories/admin-audit.repository";
import { getAuditEvent, listAuditActorOptions, listAuditLog } from "../../server/services/admin-audit-log.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the Audit log feed (admin-audit-log spec: newest first, bounded projection, read-only).
dbSuite("admin audit log list", () => {
  const fx = useCatalogFixtures();
  let adminId: string;
  const insert = (action: string, createdAt: string, extra: { actor?: string | null; outcome?: string; summary?: object | null; reason?: string | null } = {}) =>
    fx.q("INSERT INTO admin_audit_events (actor_user_id, action, entity_type, outcome, change_summary, reason, created_at) VALUES ($1, $2, 'perfume', $3, $4, $5, $6)", [
      extra.actor === undefined ? adminId : extra.actor,
      action,
      extra.outcome ?? "success",
      extra.summary === undefined ? null : JSON.stringify(extra.summary),
      extra.reason ?? null,
      createdAt,
    ]);
  const count = async () => Number((await fx.q("SELECT count(*)::int AS n FROM admin_audit_events"))[0]!.n);

  beforeEach(async () => {
    adminId = (await fx.q("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name) VALUES ('+989129990011', now(), 'Mina', 'Rad') RETURNING id"))[0]!.id as string;
  });

  it("lists the newest events first with the actor and a change count that equals the summary's rows", async () => {
    await insert("product.update", "2026-10-24T08:00:00Z", { summary: { name: { from: "A", to: "B" }, slug: { from: "a", to: "b" } }, reason: "typo" });
    await insert("telegram-binding.stop", "2026-10-25T08:00:00Z", { actor: null, summary: {} });
    const { items } = await listAuditLog({ db: fx.db });
    expect(items.map((item) => item.action)).toEqual(["telegram-binding.stop", "product.update"]);
    expect(items[0]).toMatchObject({ actor: null, changeCount: 0, outcome: "success" });
    expect(items[1]).toMatchObject({ actor: { id: adminId, givenName: "Mina", familyName: "Rad", phoneE164: "+989129990011" }, changeCount: 2, reason: "typo" });
    expect(Object.keys(items[1]!)).not.toContain("changeSummary");
  });

  it("returns only the newest 20 and keeps denied and failed rows with their outcome", async () => {
    for (let i = 0; i < 22; i++) await insert("product.update", `2026-10-24T08:${String(i).padStart(2, "0")}:00Z`, { outcome: i === 21 ? "denied" : i === 20 ? "failed" : "success" });
    const { items } = await listAuditLog({ db: fx.db });
    expect(items).toHaveLength(20);
    expect(items.slice(0, 2).map((item) => item.outcome)).toEqual(["denied", "failed"]);
  });

  it("counts a 14-entry price map as 14 changes and reads an unknown key as it is", async () => {
    const prices = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`p${i}`, { from: i, to: i + 1 }]));
    await insert("bottle-size.prices", "2026-10-24T08:00:00Z", { summary: { prices } });
    await insert("policy_page.update", "2026-10-24T09:00:00Z", { summary: null });
    const { items } = await listAuditLog({ db: fx.db });
    expect(items.map((item) => [item.action, item.changeCount])).toEqual([["policy_page.update", 0], ["bottle-size.prices", 14]]);
  });

  it("writes no audit event when the log is read", async () => {
    await insert("product.update", "2026-10-24T08:00:00Z");
    const before = await count();
    await listAuditLog({ db: fx.db });
    expect(await count()).toBe(before);
  });

  describe("paging", () => {
    const seed = (n: number, at: (i: number) => string) =>
      fx.q("INSERT INTO admin_audit_events (actor_user_id, action, entity_type, outcome, created_at) SELECT $1, 'product.update', 'perfume', 'success', ts::timestamptz FROM unnest($2::text[]) AS ts", [adminId, Array.from({ length: n }, (_, i) => at(i))]);
    const walk = async (cursorKey: "nextCursor" | "previousCursor", start?: string) => {
      const pages = [];
      let cursor = start;
      for (let guard = 0; guard < 10; guard++) {
        const page = await listAuditLog({ db: fx.db }, { cursor: cursor });
        pages.push(page);
        cursor = page[cursorKey] ?? undefined;
        if (!cursor) break;
      }
      return pages;
    };

    it("pages 45 events as 20, 20 and 5 newest-first with null cursors at both ends, and back again", async () => {
      await seed(45, (i) => `2026-10-24T08:00:${String(i).padStart(2, "0")}Z`);
      const forward = await walk("nextCursor");
      expect(forward.map((page) => page.items.length)).toEqual([20, 20, 5]);
      expect(forward[0]!.previousCursor).toBeNull();
      expect(forward[2]!.nextCursor).toBeNull();
      const all = forward.flatMap((page) => page.items.map((item) => item.id));
      expect(new Set(all).size).toBe(45);
      const times = forward.flatMap((page) => page.items.map((item) => item.createdAt));
      expect(times).toEqual([...times].sort().reverse());
      const back = await walk("previousCursor", forward[2]!.previousCursor!);
      expect(back.map((page) => page.items.map((item) => item.id))).toEqual([forward[1]!.items.map((item) => item.id), forward[0]!.items.map((item) => item.id)]);
      expect(back[1]!.previousCursor).toBeNull();
    });

    it("shows each of 30 events with one created_at exactly once, in id descending order", async () => {
      await seed(30, () => "2026-10-24T08:00:00Z");
      const ids = (await walk("nextCursor")).flatMap((page) => page.items.map((item) => item.id));
      expect(ids).toHaveLength(30);
      expect(new Set(ids).size).toBe(30);
      expect(ids).toEqual([...ids].sort().reverse());
    });

    it("neither skips nor repeats two events 300 microseconds apart across a page boundary", async () => {
      // 19 newer events, then the pair that straddles the boundary (positions 20 and 21), then older ones.
      await seed(19, (i) => `2026-10-24T09:00:${String(i).padStart(2, "0")}Z`);
      await seed(1, () => "2026-10-24T08:00:00.000600Z");
      await seed(1, () => "2026-10-24T08:00:00.000300Z");
      await seed(3, (i) => `2026-10-24T07:00:0${i}Z`);
      const pages = await walk("nextCursor");
      const ids = pages.flatMap((page) => page.items.map((item) => item.id));
      expect(ids).toHaveLength(24);
      expect(new Set(ids).size).toBe(24);
      expect(pages[0]!.items).toHaveLength(20);
    });

    it("restarts at the newest events for a malformed, tampered or exhausted cursor", async () => {
      await seed(25, (i) => `2026-10-24T08:00:${String(i).padStart(2, "0")}Z`);
      const newest = (await listAuditLog({ db: fx.db })).items.map((item) => item.id);
      for (const bad of ["garbage", Buffer.from('{"v":1,"k":"audit-next","t":"nope","i":"x"}').toString("base64url"), Buffer.from('{"v":1,"k":"wallet","t":"2026-10-24T08:00:00Z","i":"0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"}').toString("base64url")]) {
        const page = await listAuditLog({ db: fx.db }, { cursor: bad });
        expect(page.items.map((item) => item.id)).toEqual(newest);
        expect(page.previousCursor).toBeNull();
      }
      // A well-formed Next cursor older than every event leads to an empty page, which restarts at the newest.
      const old = Buffer.from('{"v":1,"k":"audit-next","t":"2000-01-01T00:00:00Z","i":"0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"}').toString("base64url");
      expect((await listAuditLog({ db: fx.db }, { cursor: old })).items.map((item) => item.id)).toEqual(newest);
    });

    it("keeps its place by key when events are written while browsing", async () => {
      await seed(25, (i) => `2026-10-24T08:00:${String(i).padStart(2, "0")}Z`);
      const first = await listAuditLog({ db: fx.db });
      await seed(3, (i) => `2026-10-25T08:00:0${i}Z`);
      const second = await listAuditLog({ db: fx.db }, { cursor: first.nextCursor! });
      const ids = [...first.items, ...second.items].map((item) => item.id);
      expect(ids).toHaveLength(25);
      expect(new Set(ids).size).toBe(25);
    });
  });

  describe("detail", () => {
    it("returns the stored summary, request id and actor, and a 404 for an unknown id", async () => {
      const [{ id }] = await fx.q("INSERT INTO admin_audit_events (actor_user_id, action, entity_type, entity_id, outcome, change_summary, correlation_id) VALUES ($1, 'product.update', 'perfume', 'p-1', 'success', $2, 'req-1') RETURNING id", [adminId, JSON.stringify({ name: { from: "A", to: "B" } })]) as { id: string }[];
      expect(await getAuditEvent({ db: fx.db }, id)).toMatchObject({ id, action: "product.update", entityId: "p-1", correlationId: "req-1", summary: { name: { from: "A", to: "B" } }, actor: { givenName: "Mina" } });
      await expect(getAuditEvent({ db: fx.db }, "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b")).rejects.toMatchObject({ statusCode: 404, data: { code: "not_found" } });
    });
  });

  describe("sentences", () => {
    const user = async (given: string | null, family: string | null, phone: string) =>
      (await fx.q("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name) VALUES ($1, now(), $2, $3) RETURNING id", [phone, given, family]))[0]!.id as string;

    it("carries only allow-listed facts and names targets by name, never by phone, with one lookup per entity type", async () => {
      const targets = [await user("Maryam", "Hosseini", "+989129990021"), await user(null, null, "+989129990022")];
      await insert("wallet.adjust", "2026-10-24T08:00:03Z", { summary: { userId: targets[0], amountToman: -150000, balanceBeforeToman: 999111, balanceAfterToman: 888222, ledgerEntryId: "L1" }, reason: "Duplicate credit" });
      await insert("wallet.adjust", "2026-10-24T08:00:02Z", { summary: { userId: targets[1], amountToman: 5000, balanceAfterToman: 123456 } });
      await insert("user.disable", "2026-10-24T08:00:01Z", { summary: { userId: targets[0] } });
      await insert("reconciliation.resolve", "2026-10-24T08:00:00Z", { summary: { resolution: "no_funds_received", confirmedAmountToman: null, evidenceReference: "EVIDENCE-TEXT", amountMismatchReason: "MISMATCH-TEXT" } });
      await insert("role.update", "2026-10-24T07:59:00Z", { summary: { added: ["a"], removed: [] } });
      await insert("brand.create", "2026-10-24T07:58:00Z", { summary: { name: "Dior" } });
      const spies = { user: vi.spyOn(repository, "lookupUserNames"), role: vi.spyOn(repository, "lookupRoleNames"), order: vi.spyOn(repository, "lookupOrderNumbers") };
      const page = await listAuditLog({ db: fx.db });
      expect(spies.user).toHaveBeenCalledTimes(1);
      expect(spies.role).toHaveBeenCalledTimes(0); // the role event's entity id is not a role uuid in this fixture
      expect(spies.order).toHaveBeenCalledTimes(0);
      Object.values(spies).forEach((spy) => spy.mockRestore());
      expect(page.targets.user).toEqual({ [targets[0]!]: "Maryam Hosseini" });
      const json = JSON.stringify(page);
      for (const leak of ["999111", "888222", "123456", "L1", "EVIDENCE-TEXT", "MISMATCH-TEXT", "+989129990021", "+989129990022", "09129990021"]) expect(json, leak).not.toContain(leak);
      const [debit, credit] = page.items;
      expect(debit).toMatchObject({ action: "wallet.adjust", facts: { amountToman: -150000 }, target: { type: "user", id: targets[0] }, reason: "Duplicate credit" });
      expect(credit!.target).toEqual({ type: "user", id: targets[1] });
      expect(page.targets.user[targets[1]!]).toBeUndefined();
      expect(page.items.at(-1)).toMatchObject({ action: "brand.create", facts: null, target: null });
    });

    it("runs no lookup when no row names a target, and one per type when several do (12 users, 5 orders, 3 roles)", async () => {
      await insert("brand.create", "2026-10-24T08:00:00Z");
      const spies = { user: vi.spyOn(repository, "lookupUserNames"), role: vi.spyOn(repository, "lookupRoleNames"), order: vi.spyOn(repository, "lookupOrderNumbers") };
      await listAuditLog({ db: fx.db });
      expect(Object.values(spies).map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0]);
      const users = await Promise.all(Array.from({ length: 12 }, (_, i) => user("U", String(i), `+9891299901${String(i).padStart(2, "0")}`)));
      const roles = await Promise.all(["r1", "r2", "r3"].map(async (name) => (await fx.q("INSERT INTO roles (name) VALUES ($1) RETURNING id", [name]))[0]!.id as string));
      const orderIds = Array.from({ length: 5 }, () => crypto.randomUUID());
      let second = 0;
      for (const id of users) await fx.q("INSERT INTO admin_audit_events (actor_user_id, action, entity_type, entity_id, outcome, created_at) VALUES ($1, 'user.enable', 'user', $2, 'success', $3)", [adminId, id, `2026-10-25T08:00:${String(second++).padStart(2, "0")}Z`]);
      for (const id of roles) await fx.q("INSERT INTO admin_audit_events (actor_user_id, action, entity_type, entity_id, outcome, change_summary, created_at) VALUES ($1, 'role.update', 'role', $2, 'success', '{}', $3)", [adminId, id, `2026-10-25T08:00:${String(second++).padStart(2, "0")}Z`]);
      for (const id of orderIds) await fx.q("INSERT INTO admin_audit_events (actor_user_id, action, entity_type, entity_id, outcome, created_at) VALUES ($1, 'order.ship', 'order', $2, 'success', $3)", [adminId, id, `2026-10-25T08:00:${String(second++).padStart(2, "0")}Z`]);
      spies.user.mockClear(); spies.role.mockClear(); spies.order.mockClear();
      const page = await listAuditLog({ db: fx.db });
      expect(page.items).toHaveLength(20);
      expect(Object.values(spies).map((spy) => spy.mock.calls.length)).toEqual([1, 1, 1]);
      Object.values(spies).forEach((spy) => spy.mockRestore());
    });
  });

  describe("filters", () => {
    const withUser = async (given: string, phone: string) => (await fx.q("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name) VALUES ($1, now(), $2, 'X') RETURNING id", [phone, given]))[0]!.id as string;
    const actions = async (query: Parameters<typeof listAuditLog>[1]) => (await listAuditLog({ db: fx.db }, query)).items.map((item) => item.action);

    it("combines group and actor: Sara's Sales events only; System lists events with no actor", async () => {
      const sara = await withUser("Sara", "+989129990031");
      const reza = await withUser("Reza", "+989129990032");
      await insert("product.update", "2026-10-24T08:00:01Z", { actor: sara });
      await insert("order.ship", "2026-10-24T08:00:02Z", { actor: sara });
      await insert("order.deliver", "2026-10-24T08:00:03Z", { actor: reza });
      await insert("telegram-binding.stop", "2026-10-24T08:00:04Z", { actor: null });
      expect(await actions({ group: "sales", actor: sara })).toEqual(["order.ship"]);
      expect(await actions({ actor: sara })).toEqual(["order.ship", "product.update"]);
      expect(await actions({ actor: "system" })).toEqual(["telegram-binding.stop"]);
    });

    it("includes an unknown action key only when no group is chosen", async () => {
      await insert("policy_page.update", "2026-10-24T08:00:01Z");
      await insert("discount.update", "2026-10-24T08:00:02Z");
      expect(await actions({})).toEqual(["discount.update", "policy_page.update"]);
      expect(await actions({ group: "merchandising" })).toEqual(["discount.update"]);
    });

    it("reads From and To as inclusive Tehran days: 21:00 UTC the day before is 00:30 Tehran, 20:00 UTC is not", async () => {
      await insert("product.update", "2026-10-24T21:00:00Z");
      await insert("brand.update", "2026-10-24T20:00:00Z");
      expect(await actions({ from: "2026-10-25", to: "2026-10-25" })).toEqual(["product.update"]);
      expect(await actions({ from: "2026-10-24", to: "2026-10-24" })).toEqual(["brand.update"]);
      expect(await actions({ to: "2026-10-24" })).toEqual(["brand.update"]);
      expect(await actions({ from: "2026-10-25" })).toEqual(["product.update"]);
    });

    it("gives the empty page, not an error, when To is earlier than From", async () => {
      await insert("product.update", "2026-10-24T21:00:00Z");
      expect(await actions({ from: "2026-10-26", to: "2026-10-25" })).toEqual([]);
    });

    it("matches only an exact entity id or request id", async () => {
      await fx.q("INSERT INTO admin_audit_events (actor_user_id, action, entity_type, entity_id, outcome, correlation_id, created_at) VALUES ($1, 'brand.update', 'brand', 'ent-1', 'success', 'req_51d7b0aa', '2026-10-24T08:00:01Z'), ($1, 'brand.create', 'brand', 'ent-2', 'success', 'req_51d7b0aa', '2026-10-24T08:00:02Z'), ($1, 'brand.delete', 'brand', 'req_51d7b0aa', 'success', NULL, '2026-10-24T08:00:03Z'), ($1, 'role.create', 'role', 'ent-3', 'success', 'other', '2026-10-24T08:00:04Z')", [adminId]);
      expect(await actions({ q: "req_51d7b0aa" })).toEqual(["brand.delete", "brand.create", "brand.update"]);
      expect(await actions({ q: "ent-1" })).toEqual(["brand.update"]);
      expect(await actions({ q: "req_51d7" })).toEqual([]);
      expect(await actions({ q: "REQ_51D7B0AA" })).toEqual([]);
    });

    it("pages a filtered feed by its own cursor", async () => {
      for (let i = 0; i < 25; i++) await insert("order.ship", `2026-10-24T08:00:${String(i).padStart(2, "0")}Z`);
      for (let i = 0; i < 5; i++) await insert("product.update", `2026-10-24T09:00:0${i}Z`);
      const first = await listAuditLog({ db: fx.db }, { group: "sales" });
      expect(first.items).toHaveLength(20);
      expect(first.items.every((item) => item.action === "order.ship")).toBe(true);
      const second = await listAuditLog({ db: fx.db }, { group: "sales", cursor: first.nextCursor! });
      expect(second.items).toHaveLength(5);
      expect(second.nextCursor).toBeNull();
    });

    it("lists the distinct actors with an event, ordered by name, and no system actor", async () => {
      const zed = await withUser("Zed", "+989129990033");
      const amy = await withUser("Amy", "+989129990034");
      await insert("product.update", "2026-10-24T08:00:01Z", { actor: zed });
      await insert("product.update", "2026-10-24T08:00:02Z", { actor: zed });
      await insert("product.update", "2026-10-24T08:00:03Z", { actor: amy });
      await insert("telegram-binding.stop", "2026-10-24T08:00:04Z", { actor: null });
      await withUser("Nobody", "+989129990035");
      const { items } = await listAuditActorOptions({ db: fx.db });
      expect(items.map((actor) => [actor.id, actor.givenName])).toEqual([[amy, "Amy"], [zed, "Zed"]]);
      expect(items.some((actor) => actor.givenName === "Nobody")).toBe(false);
    });
  });

  describe("open links and the entity chip", () => {
    const withRow = (action: string, entityType: string, entityId: string | null, at: string, summary: object | null = null) =>
      fx.q("INSERT INTO admin_audit_events (actor_user_id, action, entity_type, entity_id, outcome, change_summary, created_at) VALUES ($1, $2, $3, $4, 'success', $5, $6)", [adminId, action, entityType, entityId, summary ? JSON.stringify(summary) : null, at]);

    it("carries a link only while the record exists, never for a delete or a list-only page, in one lookup per type", async () => {
      const brand = (await fx.q("INSERT INTO brands (name_en) VALUES ('Dior') RETURNING id"))[0]!.id as string;
      const perfume = (await fx.perfume({ brandId: brand, nameEn: "Sauvage", nameFa: "ساواژ", image: false })).id;
      const gone = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
      await withRow("product.update", "perfume", perfume, "2026-10-24T08:00:06Z");
      await withRow("product.update", "perfume", gone, "2026-10-24T08:00:05Z");
      await withRow("user.disable", "user", adminId, "2026-10-24T08:00:04Z");
      await withRow("user.disable", "user", gone, "2026-10-24T08:00:03Z");
      await withRow("brand.delete", "brand", brand, "2026-10-24T08:00:02Z");
      await withRow("brand.update", "brand", brand, "2026-10-24T08:00:01Z");
      await withRow("shop_settings.update_tracking", "shop_settings", "1", "2026-10-24T08:00:00Z");
      const spies = { user: vi.spyOn(repository, "lookupUserNames"), perfume: vi.spyOn(repository, "lookupPerfumeNames"), order: vi.spyOn(repository, "lookupOrderNumbers") };
      const { items, targets } = await listAuditLog({ db: fx.db });
      expect([spies.user.mock.calls.length, spies.perfume.mock.calls.length, spies.order.mock.calls.length]).toEqual([1, 1, 0]);
      Object.values(spies).forEach((spy) => spy.mockRestore());
      const links = Object.fromEntries(items.map((item) => [`${item.action}:${item.entityId}`, item.link]));
      expect(links[`product.update:${perfume}`]).toEqual({ kind: "product", path: `/admin/products/${perfume}`, permission: "view-products" });
      expect(links[`product.update:${gone}`]).toBeNull();
      expect(links[`user.disable:${adminId}`]).toEqual({ kind: "user", path: `/admin/users/${adminId}`, permission: "view-users" });
      expect(links[`user.disable:${gone}`]).toBeNull();
      expect(links[`brand.delete:${brand}`]).toBeNull();
      expect(links[`brand.update:${brand}`]).toBeNull();
      expect(links["shop_settings.update_tracking:1"]).toEqual({ kind: "settings", path: "/admin/shop-settings", permission: "view-shop-settings" });
      expect(targets.perfume[perfume]).toEqual({ en: "Sauvage", fa: "ساواژ" });
      expect(JSON.stringify(items)).not.toContain("lookup");
    });

    it("keeps a link for a user who exists but has no name, and never exposes the phone", async () => {
      const unnamed = (await fx.q("INSERT INTO users (phone_e164, phone_verified_at) VALUES ('+989129990041', now()) RETURNING id"))[0]!.id as string;
      await withRow("user.promote", "user", unnamed, "2026-10-24T08:00:00Z");
      const page = await listAuditLog({ db: fx.db });
      expect(page.items[0]!.link).toMatchObject({ kind: "user" });
      expect(page.targets.user[unnamed]).toBeUndefined();
      expect(JSON.stringify(page)).not.toContain("9129990041");
    });

    it("restricts the feed to one entity, names it in targets, and ignores either half alone", async () => {
      const order = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
      await withRow("order.ship", "order", order, "2026-10-24T08:00:02Z");
      await withRow("order.deliver", "order", order, "2026-10-24T08:00:01Z");
      await withRow("order.ship", "order", "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e", "2026-10-24T08:00:03Z");
      expect((await listAuditLog({ db: fx.db }, { entityType: "order", entityId: order })).items.map((item) => item.action)).toEqual(["order.ship", "order.deliver"]);
      expect((await listAuditLog({ db: fx.db }, { entityType: "order" })).items).toHaveLength(3);
      expect((await listAuditLog({ db: fx.db }, { entityId: order })).items).toHaveLength(3);
      expect((await listAuditLog({ db: fx.db }, { entityType: "role", entityId: order })).items).toEqual([]);
    });
  });
});
