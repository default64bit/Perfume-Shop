// @vitest-environment node
import { expect, it, vi } from "vitest";
import type { Db } from "../../server/database/types";
import { trackingEditsOf } from "../../server/repositories/admin-order-detail.repository";
import { ATTEMPT_DEDUPE_MS, entityIdFromRoute, recordAdminAttempt, type AdminAttempt } from "../../server/services/admin-audit.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for recording a refused admin attempt (audit-log spec "Failed attempts are recorded
// safely"): the closed event contents, the 15-minute dedupe and the best-effort write.
dbSuite("recording refused admin attempts", () => {
  const fx = useCatalogFixtures();
  const BRAND = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
  const attemptOf = (actorUserId: string, over: Partial<AdminAttempt> = {}): AdminAttempt => ({
    actorUserId,
    action: "brand.delete",
    entityType: "brand",
    entityId: BRAND,
    outcome: "denied",
    reasonCode: "missing_permission",
    permissions: ["manage-brands"],
    method: "DELETE",
    route: "/api/v1/admin/brands/:id",
    correlationId: "req-7",
    ...over,
  });
  const rows = () => fx.q("SELECT * FROM admin_audit_events ORDER BY created_at, id");
  const logs: { level: string; message: string; fields: Record<string, unknown> }[] = [];
  const log = (level: "warn" | "error", message: string, fields: Record<string, unknown>) => void logs.push({ level, message, fields });
  const record = (attempt: AdminAttempt, now?: Date) => recordAdminAttempt({ db: fx.db, log, ...(now ? { now: () => now } : {}) }, attempt);

  it("writes one denied event holding only the closed contents", async () => {
    logs.length = 0;
    const actor = await fx.user();
    expect(await record(attemptOf(actor))).toBe("written");
    const [event, ...rest] = await rows();
    expect(rest).toEqual([]);
    expect(event).toMatchObject({
      actor_user_id: actor,
      action: "brand.delete",
      entity_type: "brand",
      entity_id: BRAND,
      outcome: "denied",
      reason: null,
      correlation_id: "req-7",
      change_summary: { reasonCode: "missing_permission", permissions: ["manage-brands"], method: "DELETE", route: "/api/v1/admin/brands/:id" },
    });
    expect(Object.keys(event!.change_summary as object).sort()).toEqual(["method", "permissions", "reasonCode", "route"]);
    expect(logs).toEqual([]);
  });

  it("writes a non-uuid id as null and keeps the caller's own uuid, never checking it exists", () => {
    expect(entityIdFromRoute("not-a-uuid")).toBeNull();
    expect(entityIdFromRoute("1; drop table")).toBeNull();
    expect(entityIdFromRoute(undefined)).toBeNull();
    expect(entityIdFromRoute(BRAND)).toBe(BRAND);
  });

  it("writes the same refusal once within 15 minutes, logging every skipped attempt, and again after the window (just under and over the window)", async () => {
    logs.length = 0;
    const actor = await fx.user();
    // The table is append-only, so time moves forward instead of the row backward: the attempt is made `ms` later.
    const later = (ms: number) => new Date(Date.now() + ms);
    await record(attemptOf(actor));
    expect(await record(attemptOf(actor), later(ATTEMPT_DEDUPE_MS - 60_000))).toBe("deduplicated"); // 14:00 later
    expect(await record(attemptOf(actor), later(ATTEMPT_DEDUPE_MS - 5000))).toBe("deduplicated"); // 14:55 later
    expect(logs.map((entry) => entry.message)).toEqual(["admin_attempt_not_recorded", "admin_attempt_not_recorded"]);
    expect(logs[0]!.fields).toMatchObject({ reasonCode: "missing_permission", action: "brand.delete", actorId: actor, requestId: "req-7" });
    expect(await record(attemptOf(actor), later(ATTEMPT_DEDUPE_MS + 5000))).toBe("written"); // 15:05 later
    expect(await rows()).toHaveLength(2);
  });

  it("does not dedupe another admin, another record, another action or another reason", async () => {
    const actor = await fx.user();
    const other = await fx.user();
    await record(attemptOf(actor));
    for (const attempt of [attemptOf(other), attemptOf(actor, { entityId: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c" }), attemptOf(actor, { action: "brand.update" }), attemptOf(actor, { entityId: null })]) expect(await record(attempt)).toBe("written");
    expect(await rows()).toHaveLength(5);
  });

  it("answers normally and logs audit_write_failed with the request id when the insert fails or times out", async () => {
    logs.length = 0;
    const actor = await fx.user();
    const failing = { transaction: () => Promise.reject(new Error("insert refused")) } as unknown as Db;
    expect(await recordAdminAttempt({ db: failing, log }, attemptOf(actor))).toBe("failed");
    const hanging = { transaction: () => new Promise(() => {}) } as unknown as Db;
    vi.useFakeTimers();
    const pending = recordAdminAttempt({ db: hanging, log, timeoutMs: 50 }, attemptOf(actor));
    await vi.advanceTimersByTimeAsync(60);
    expect(await pending).toBe("failed");
    vi.useRealTimers();
    expect(logs.map((entry) => entry.message)).toEqual(["audit_write_failed", "audit_write_failed"]);
    expect(logs[0]!.fields).toMatchObject({ outcome: "denied", action: "brand.delete", reasonCode: "missing_permission", actorId: actor, requestId: "req-7", errorClass: "Error" });
    expect(logs[1]!.fields).toMatchObject({ errorClass: "AuditWriteTimeout" });
    expect(JSON.stringify(logs)).not.toContain("insert refused");
    expect(await rows()).toEqual([]);
  });

  it("is never read as business history: a denied tracking event does not appear among an order's tracking edits", async () => {
    const actor = await fx.user();
    const order = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
    await record(attemptOf(actor, { action: "order.update_tracking", entityType: "order", entityId: order, route: "/api/v1/admin/orders/:id/tracking", method: "PUT", permissions: ["manage-order-fulfillment"] }));
    expect(await trackingEditsOf(fx.db, order)).toEqual([]);
    await fx.q("INSERT INTO admin_audit_events (actor_user_id, action, entity_type, entity_id, outcome, change_summary) VALUES ($1, 'order.update_tracking', 'order', $2, 'success', $3)", [actor, order, JSON.stringify({ old: null, new: "RX1" })]);
    expect((await trackingEditsOf(fx.db, order)).map((edit) => edit.trackingCode)).toEqual(["RX1"]);
  });
});
