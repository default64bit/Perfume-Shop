// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { getAuditEvent, listAuditLog } from "../../server/services/admin-audit-log.service";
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
    await insert("faq.reorder", "2026-10-24T09:00:00Z", { summary: null });
    const { items } = await listAuditLog({ db: fx.db });
    expect(items.map((item) => [item.action, item.changeCount])).toEqual([["faq.reorder", 0], ["bottle-size.prices", 14]]);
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
        const page = await listAuditLog({ db: fx.db }, cursor);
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
        const page = await listAuditLog({ db: fx.db }, bad);
        expect(page.items.map((item) => item.id)).toEqual(newest);
        expect(page.previousCursor).toBeNull();
      }
      // A well-formed Next cursor older than every event leads to an empty page, which restarts at the newest.
      const old = Buffer.from('{"v":1,"k":"audit-next","t":"2000-01-01T00:00:00Z","i":"0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"}').toString("base64url");
      expect((await listAuditLog({ db: fx.db }, old)).items.map((item) => item.id)).toEqual(newest);
    });

    it("keeps its place by key when events are written while browsing", async () => {
      await seed(25, (i) => `2026-10-24T08:00:${String(i).padStart(2, "0")}Z`);
      const first = await listAuditLog({ db: fx.db });
      await seed(3, (i) => `2026-10-25T08:00:0${i}Z`);
      const second = await listAuditLog({ db: fx.db }, first.nextCursor!);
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
});
