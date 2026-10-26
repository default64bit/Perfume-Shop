// @vitest-environment node
import { beforeEach, expect, it } from "vitest";
import { listAuditLog } from "../../server/services/admin-audit-log.service";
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
});
