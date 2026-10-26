// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { createDiscount, deleteDiscount, disableDiscount, enableDiscount, listAdminDiscounts, saveDiscount } from "../../server/services/admin-discounts.service";
import { discountCreateSchema, discountSaveSchema, type AdminDiscountRow, type DiscountCreateBody, type DiscountSaveBody } from "../../shared/schemas/admin-discounts";
import { createDiscountFactory } from "../fixtures/discount-factory";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the admin discounts API (admin-discounts spec): the list with derived
// status and usage at server time, create and save with their rules, locked fields once used,
// enable, disable and delete, stale versions, audit contents, and a limit change racing a reservation.
// The window instants are Asia/Tehran midnights: 1 Farvardin 1405 00:00 is 2026-03-20T20:30:00Z.
const FARVARDIN_1 = new Date("2026-03-20T20:30:00.000Z");
const FARVARDIN_2 = new Date("2026-03-21T20:30:00.000Z");
const ZERO = "00000000-0000-4000-8000-000000000000";
const iso = (date: Date) => date.toISOString();

dbSuite("admin discounts API", () => {
  const fx = useCatalogFixtures();
  const factory = () => createDiscountFactory(fx.q);
  let actorId: string;
  let NOW = new Date("2026-06-01T12:00:00.000Z");
  const ctx = () => ({ actorUserId: actorId });
  const deps = () => ({ db: fx.db, now: () => NOW });
  const list = (query: Partial<Parameters<typeof listAdminDiscounts>[1]> = {}) => listAdminDiscounts(deps(), { page: 1, ...query });
  const codes = async (query?: Parameters<typeof list>[0]) => (await list(query)).items.map((item) => item.code);
  const failure = async (promise: Promise<unknown>) => (await promise.then(() => null, (error: unknown) => error)) as { statusCode: number; data: { code: string; usedCount?: number; fieldErrors?: Record<string, string[]>; current?: Record<string, unknown> } } | null;
  const body = (over: Partial<Record<keyof DiscountCreateBody, unknown>> = {}): DiscountCreateBody =>
    discountCreateSchema.parse({ code: "SPRING", percentage: 20, startsAt: iso(FARVARDIN_1), endsAt: iso(FARVARDIN_2), enabled: true, ...over });
  /** A save body that repeats the current code unless told otherwise (a bare `{ updatedAt }` stands for the default SPRING code). */
  const saveBody = (current: Partial<AdminDiscountRow> & { updatedAt: string }, over: Partial<Record<keyof DiscountSaveBody, unknown>> = {}): DiscountSaveBody =>
    discountSaveSchema.parse({
      code: current.code ?? "SPRING",
      percentage: current.percentage ?? 20,
      startsAt: current.startsAt ?? iso(FARVARDIN_1),
      endsAt: current.endsAt ?? iso(FARVARDIN_2),
      minSubtotalToman: current.minSubtotalToman ?? null,
      maxRedemptions: current.maxRedemptions ?? null,
      enabled: current.enabled ?? true,
      expectedUpdatedAt: current.updatedAt,
      ...over,
    });
  const audits = async () => fx.q("SELECT * FROM admin_audit_events WHERE entity_type = 'discount' ORDER BY created_at, id");
  const row = async (id: string) => (await fx.q("SELECT * FROM discount_codes WHERE id = $1", [id]))[0]!;

  beforeEach(async () => {
    NOW = new Date("2026-06-01T12:00:00.000Z");
    actorId = await fx.user();
  });
  afterEach(async () => {
    for (const table of ["discount_reservations", "discount_codes", "order_state_history", "order_items", "orders"]) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  describe("the list", () => {
    it("returns the item shape, newest first with an id tie-break, 20 per page", async () => {
      NOW = new Date(); // the factory's default window is around the real clock
      const f = factory();
      const old = await f.discount({ code: "OLD", createdAt: new Date("2026-01-01T00:00:00Z") });
      const fresh = await f.discount({ code: "FRESH", createdAt: new Date("2026-02-01T00:00:00Z"), percentage: 15, minSubtotalToman: 500_000, maxRedemptions: 50 });
      const tieA = await f.discount({ code: "TIEA", createdAt: new Date("2026-01-15T00:00:00Z") });
      const tieB = await f.discount({ code: "TIEB", createdAt: new Date("2026-01-15T00:00:00Z") });
      const tied = [tieA, tieB].sort((x, y) => (x.id < y.id ? 1 : -1)).map((c) => c.code);
      expect(await codes()).toEqual(["FRESH", ...tied, "OLD"]);
      const result = await list();
      expect(result).toMatchObject({ total: 4, page: 1, pageSize: 20 });
      expect(result.items[0]).toEqual({
        id: fresh.id, code: "FRESH", percentage: 15, startsAt: expect.any(String), endsAt: expect.any(String), enabled: true, minSubtotalToman: 500_000, maxRedemptions: 50,
        usage: { paid: 0, pending: 0, remaining: 50 }, status: "active", used: false, updatedAt: expect.any(String),
      });
      expect(old.id).not.toBe(fresh.id);
    });

    it("pages by 20 and answers an empty page past the end with the real total", async () => {
      const f = factory();
      for (let i = 0; i < 25; i += 1) await f.discount({ code: `CODE${String(i).padStart(2, "0")}` });
      expect([(await list({ page: 1 })).items.length, (await list({ page: 2 })).items.length]).toEqual([20, 5]);
      expect(await list({ page: 9 })).toMatchObject({ items: [], total: 25, page: 9 });
    });

    it("counts paid, pending and remaining; a released reservation counts for nothing but still marks the code used", async () => {
      const f = factory();
      const code = await f.discount({ code: "COUNTED", maxRedemptions: 10 });
      for (const status of ["consumed", "consumed", "reserved", "released"] as const) await f.reservation({ discountCodeId: code.id, userId: await fx.user(), status });
      const [item] = (await list()).items;
      expect(item).toMatchObject({ usage: { paid: 2, pending: 1, remaining: 7 }, used: true });
      const none = await f.discount({ code: "NOLIMIT" });
      expect((await list({ q: "nolimit" })).items[0]).toMatchObject({ id: none.id, usage: { paid: 0, pending: 0, remaining: null }, used: false });
    });

    it("searches the code by contains, ignoring case, and treats % and _ literally", async () => {
      const f = factory();
      await f.discount({ code: "Spring-Sale" });
      await f.discount({ code: "SUMMER_20" });
      await f.discount({ code: "WINTER" });
      expect(await codes({ q: "SPRING" })).toEqual(["Spring-Sale"]);
      expect(await codes({ q: "sale" })).toEqual(["Spring-Sale"]);
      expect((await codes({ q: "er" })).sort()).toEqual(["SUMMER_20", "WINTER"]);
      expect(await codes({ q: "_" })).toEqual(["SUMMER_20"]);
      expect(await codes({ q: "%" })).toEqual([]);
      expect(await codes({ q: "nothing" })).toEqual([]);
    });

    describe("status and the status filter", () => {
      it("derives Disabled, Used up, Scheduled, Ended and Active in that order, and the filter agrees with every row", async () => {
        const f = factory();
        const day = 86_400_000;
        const past = { startsAt: new Date(NOW.getTime() - 10 * day), endsAt: new Date(NOW.getTime() - day) };
        const future = { startsAt: new Date(NOW.getTime() + day), endsAt: new Date(NOW.getTime() + 10 * day) };
        const current = { startsAt: new Date(NOW.getTime() - day), endsAt: new Date(NOW.getTime() + day) };
        await f.discount({ code: "DISABLEDFUTURE", enabled: false, ...future }); // Disabled wins over the window
        await f.discount({ code: "DISABLEDUSED", enabled: false, maxRedemptions: 1 });
        const usedUp = await f.discount({ code: "USEDUPCURRENT", maxRedemptions: 2, ...current });
        await f.reservation({ discountCodeId: usedUp.id, userId: await fx.user() });
        await f.reservation({ discountCodeId: usedUp.id, userId: await fx.user(), status: "consumed" });
        const usedUpFuture = await f.discount({ code: "USEDUPFUTURE", maxRedemptions: 1, ...future }); // Used up wins over Scheduled
        await f.reservation({ discountCodeId: usedUpFuture.id, userId: await fx.user() });
        await f.discount({ code: "SCHEDULED", ...future });
        await f.discount({ code: "ENDED", ...past });
        await f.discount({ code: "ACTIVE", ...current });
        await f.discount({ code: "ACTIVELIMIT", maxRedemptions: 5, ...current });
        const expected: Record<string, string[]> = {
          disabled: ["DISABLEDFUTURE", "DISABLEDUSED"],
          used_up: ["USEDUPCURRENT", "USEDUPFUTURE"],
          scheduled: ["SCHEDULED"],
          ended: ["ENDED"],
          active: ["ACTIVE", "ACTIVELIMIT"],
        };
        for (const [status, names] of Object.entries(expected)) {
          const found = await list({ status: status as "active" });
          expect(found.items.map((item) => item.code).sort(), status).toEqual(names);
          expect(found.items.every((item) => item.status === status), status).toBe(true);
          expect(found.total).toBe(names.length);
        }
        const all = await list();
        expect(all.items.map((item) => [item.code, item.status]).sort()).toEqual(Object.entries(expected).flatMap(([status, names]) => names.map((name) => [name, status])).sort());
      });

      it("flips exactly at the window edges, which are Asia/Tehran midnights", async () => {
        const f = factory();
        await f.discount({ code: "NOWRUZ", startsAt: FARVARDIN_1, endsAt: FARVARDIN_2 });
        const at = async (instant: Date) => {
          NOW = instant;
          return (await list()).items[0]!.status;
        };
        expect(await at(new Date(FARVARDIN_1.getTime() - 1))).toBe("scheduled"); // 23:59:59.999 on 29 Esfand 1404 in Tehran
        expect(await at(FARVARDIN_1)).toBe("active"); // 00:00 on 1 Farvardin 1405
        expect(await at(new Date(FARVARDIN_2.getTime() - 1))).toBe("active");
        expect(await at(FARVARDIN_2)).toBe("ended"); // the end instant itself is already outside the window
        for (const [instant, status] of [[new Date(FARVARDIN_1.getTime() - 1), "scheduled"], [FARVARDIN_1, "active"], [FARVARDIN_2, "ended"]] as const) {
          NOW = instant;
          expect((await list({ status })).total, `${status} at ${iso(instant)}`).toBe(1);
        }
      });
    });
  });

  describe("create", () => {
    it("stores the code as typed after trimming, records the creator, and audits the configuration", async () => {
      const created = await createDiscount(deps(), ctx(), body({ code: "  Spring-1  ", minSubtotalToman: 300_000, maxRedemptions: 40 }));
      expect(created).toMatchObject({ code: "Spring-1", percentage: 20, startsAt: iso(FARVARDIN_1), endsAt: iso(FARVARDIN_2), enabled: true, minSubtotalToman: 300_000, maxRedemptions: 40, used: false, usage: { paid: 0, pending: 0, remaining: 40 } });
      expect((await row(created.id)).created_by).toBe(actorId);
      const [event, ...rest] = await audits();
      expect(rest).toEqual([]);
      expect(event).toMatchObject({ action: "discount.create", entity_type: "discount", entity_id: created.id, actor_user_id: actorId, outcome: "success" });
      expect(event!.change_summary).toEqual({ code: "Spring-1", percentage: 20, startsAt: iso(FARVARDIN_1), endsAt: iso(FARVARDIN_2), minSubtotalToman: 300_000, maxRedemptions: 40, enabled: true });
    });

    it("answers 409 duplicate_code for the same code in any case, on the code field, and writes nothing", async () => {
      await createDiscount(deps(), ctx(), body({ code: "SPRING" }));
      for (const clash of ["spring", "Spring", "sPrInG"]) {
        const error = await failure(createDiscount(deps(), ctx(), body({ code: clash })));
        expect([error?.statusCode, error?.data.code, error?.data.fieldErrors], clash).toEqual([409, "duplicate_code", { code: ["duplicate_code"] }]);
      }
      expect((await list()).total).toBe(1);
      expect(await audits()).toHaveLength(1);
    });

    it("rolls back when the audit event cannot be written", async () => {
      await expect(createDiscount(deps(), { actorUserId: ZERO }, body())).rejects.toThrow();
      expect((await list()).total).toBe(0);
    });
  });

  describe("the bodies", () => {
    const create = (over: Record<string, unknown>) => discountCreateSchema.safeParse({ code: "SPRING", percentage: 20, startsAt: iso(FARVARDIN_1), endsAt: iso(FARVARDIN_2), ...over });
    const issue = (over: Record<string, unknown>) => {
      const result = create(over);
      return result.success ? null : result.error.issues.map((i) => `${i.path.join(".")}:${i.message}`);
    };

    it("accepts the bounds: code 3 and 32 characters, percentage 1 and 99, optional minimum and limit, Enabled defaulting to on", () => {
      expect(create({ code: "abc" }).success).toBe(true);
      expect(create({ code: "A".repeat(32) }).success).toBe(true);
      expect(create({ code: "a_b-9" }).success).toBe(true);
      expect(create({ percentage: 1 }).success).toBe(true);
      expect(create({ percentage: 99 }).success).toBe(true);
      expect(create({})).toMatchObject({ success: true, data: { enabled: true, minSubtotalToman: null, maxRedemptions: null } });
    });

    it("rejects bad codes, percentages, windows, minimums and limits with stable messages", () => {
      expect(issue({ code: "ab" })).toEqual(["code:too_short"]);
      expect(issue({ code: "A".repeat(33) })).toEqual(["code:too_long"]);
      for (const bad of ["has space", "SPRING!", "عطر123", "a.b"]) expect(issue({ code: bad }), bad).toEqual(["code:invalid"]);
      expect(issue({ percentage: 0 })).toEqual(["percentage:out_of_range"]);
      expect(issue({ percentage: 100 })).toEqual(["percentage:out_of_range"]);
      expect(issue({ percentage: 10.5 })).toEqual(["percentage:invalid"]);
      expect(issue({ endsAt: iso(FARVARDIN_1) })).toEqual(["endsAt:window_order"]); // equal is not forward
      expect(issue({ endsAt: iso(new Date(FARVARDIN_1.getTime() - 1)) })).toEqual(["endsAt:window_order"]);
      expect(issue({ startsAt: "yesterday" })).toEqual(["startsAt:invalid"]);
      expect(issue({ endsAt: undefined })).toEqual(["endsAt:required"]);
      expect(issue({ minSubtotalToman: 0 })).toEqual(["minSubtotalToman:out_of_range"]);
      expect(issue({ maxRedemptions: -1 })).toEqual(["maxRedemptions:out_of_range"]);
      expect(issue({ maxRedemptions: 1.5 })).toEqual(["maxRedemptions:invalid"]);
    });
  });

  describe("save", () => {
    it("fully edits a never-used code, writes the changed fields with old and new values, and moves the version", async () => {
      const created = await createDiscount(deps(), ctx(), body({ code: "SPRING", percentage: 20 }));
      await new Promise((resolve) => setTimeout(resolve, 5));
      const saved = await saveDiscount(deps(), ctx(), created.id, saveBody(created, { code: "Summer", percentage: 30, minSubtotalToman: 100_000, maxRedemptions: 5 }));
      expect(saved).toMatchObject({ code: "Summer", percentage: 30, minSubtotalToman: 100_000, maxRedemptions: 5 });
      expect(saved.updatedAt > created.updatedAt).toBe(true);
      const events = await audits();
      expect(events.map((e) => e.action)).toEqual(["discount.create", "discount.update"]);
      expect(events[1]!.change_summary).toEqual({
        code: { from: "SPRING", to: "Summer" },
        percentage: { from: 20, to: 30 },
        minSubtotalToman: { from: null, to: 100_000 },
        maxRedemptions: { from: null, to: 5 },
      });
    });

    it("treats a save that changes nothing as no change: no write, no new version, no audit event", async () => {
      const created = await createDiscount(deps(), ctx(), body());
      const again = await saveDiscount(deps(), ctx(), created.id, saveBody(created));
      expect(again.updatedAt).toBe(created.updatedAt);
      expect(await audits()).toHaveLength(1);
    });

    it("answers 409 stale_version with the current code when the version is old, and changes nothing", async () => {
      const created = await createDiscount(deps(), ctx(), body());
      await saveDiscount(deps(), ctx(), created.id, saveBody(created, { percentage: 25 }));
      const error = await failure(saveDiscount(deps(), ctx(), created.id, saveBody(created, { percentage: 40 })));
      expect([error?.statusCode, error?.data.code]).toEqual([409, "stale_version"]);
      expect(error?.data.current).toMatchObject({ id: created.id, percentage: 25 });
      expect((await row(created.id)).percentage).toBe(25);
    });

    it("answers 404 for an unknown code and 409 duplicate_code when the new code belongs to another", async () => {
      expect((await failure(saveDiscount(deps(), ctx(), ZERO, saveBody({ updatedAt: iso(NOW) }))))?.statusCode).toBe(404);
      await createDiscount(deps(), ctx(), body({ code: "TAKEN" }));
      const mine = await createDiscount(deps(), ctx(), body({ code: "MINE" }));
      expect((await failure(saveDiscount(deps(), ctx(), mine.id, saveBody(mine, { code: "taken" }))))?.data.code).toBe("duplicate_code");
      expect((await row(mine.id)).code).toBe("MINE");
    });

    describe("a used code", () => {
      for (const status of ["reserved", "consumed", "released"] as const) {
        it(`locks the code text and percentage once it has a ${status} reservation, but not the rest`, async () => {
          const f = factory();
          const created = await createDiscount(deps(), ctx(), body({ code: "SPRING", percentage: 20 }));
          await f.reservation({ discountCodeId: created.id, userId: await fx.user(), status });
          const locked = await failure(saveDiscount(deps(), ctx(), created.id, saveBody(created, { code: "Other", percentage: 30 })));
          expect([locked?.statusCode, locked?.data.code]).toEqual([409, "field_locked"]);
          expect(locked?.data.fieldErrors).toEqual({ code: ["field_locked"], percentage: ["field_locked"] });
          expect((await failure(saveDiscount(deps(), ctx(), created.id, saveBody(created, { percentage: 21 }))))?.data.fieldErrors).toEqual({ percentage: ["field_locked"] });
          // Even a change of case is a change of the code text.
          expect((await failure(saveDiscount(deps(), ctx(), created.id, saveBody(created, { code: "spring" }))))?.data.code).toBe("field_locked");
          expect(await row(created.id)).toMatchObject({ code: "SPRING", percentage: 20 });
          const edited = await saveDiscount(deps(), ctx(), created.id, saveBody(created, { endsAt: iso(new Date(FARVARDIN_2.getTime() + 86_400_000)), minSubtotalToman: 50_000, maxRedemptions: 9, enabled: false }));
          expect(edited).toMatchObject({ code: "SPRING", percentage: 20, minSubtotalToman: 50_000, maxRedemptions: 9, enabled: false, used: true });
        });
      }
    });

    describe("the redemption limit", () => {
      it("cannot go below the current usage (422 limit_below_usage with usedCount), but may equal it", async () => {
        const f = factory();
        const created = await createDiscount(deps(), ctx(), body({ maxRedemptions: 50 }));
        for (let i = 0; i < 12; i += 1) await f.reservation({ discountCodeId: created.id, userId: await fx.user(), status: i % 2 ? "consumed" : "reserved" });
        const error = await failure(saveDiscount(deps(), ctx(), created.id, saveBody(created, { maxRedemptions: 10 })));
        expect([error?.statusCode, error?.data.code, error?.data.usedCount]).toEqual([422, "limit_below_usage", 12]);
        expect((await row(created.id)).max_redemptions).toBe(50);
        expect((await saveDiscount(deps(), ctx(), created.id, saveBody(created, { maxRedemptions: 12 }))).usage).toEqual({ paid: 6, pending: 6, remaining: 0 });
        expect((await saveDiscount(deps(), ctx(), created.id, saveBody({ updatedAt: (await list()).items[0]!.updatedAt }, { maxRedemptions: null }))).usage.remaining).toBeNull();
      });

      it("a released reservation frees its unit: the usage is what the code counts, not the rows", async () => {
        const f = factory();
        const created = await createDiscount(deps(), ctx(), body({ maxRedemptions: 3 }));
        for (const status of ["reserved", "released", "released"] as const) await f.reservation({ discountCodeId: created.id, userId: await fx.user(), status });
        expect((await saveDiscount(deps(), ctx(), created.id, saveBody(created, { maxRedemptions: 1 }))).maxRedemptions).toBe(1);
        expect((await failure(saveDiscount(deps(), ctx(), created.id, saveBody({ updatedAt: (await list()).items[0]!.updatedAt }, { maxRedemptions: 1, percentage: 25 }))))?.data.code).toBe("field_locked");
      });
    });

    it("rolls back when the audit event cannot be written", async () => {
      const created = await createDiscount(deps(), ctx(), body());
      await expect(saveDiscount(deps(), { actorUserId: ZERO }, created.id, saveBody(created, { percentage: 50 }))).rejects.toThrow();
      expect((await row(created.id)).percentage).toBe(20);
    });
  });

  describe("enable and disable", () => {
    it("flips Enabled, audits each, and answers 409 invalid_transition for the state it is already in", async () => {
      const created = await createDiscount(deps(), ctx(), body());
      await new Promise((resolve) => setTimeout(resolve, 5));
      const disabled = await disableDiscount(deps(), ctx(), created.id, created.updatedAt);
      expect(disabled).toMatchObject({ enabled: false, status: "disabled" });
      expect(disabled.updatedAt > created.updatedAt).toBe(true);
      expect((await failure(disableDiscount(deps(), ctx(), created.id, disabled.updatedAt)))?.data.code).toBe("invalid_transition");
      await new Promise((resolve) => setTimeout(resolve, 5));
      const enabled = await enableDiscount(deps(), ctx(), created.id, disabled.updatedAt);
      expect(enabled.enabled).toBe(true);
      expect((await failure(enableDiscount(deps(), ctx(), created.id, enabled.updatedAt)))?.data.code).toBe("invalid_transition");
      const events = (await audits()).filter((e) => e.action !== "discount.create");
      expect(events.map((e) => e.action)).toEqual(["discount.disable", "discount.enable"]);
      expect(events[0]).toMatchObject({ entity_id: created.id, actor_user_id: actorId });
    });

    it("answers 409 stale_version with the current code for an old version, and 404 for an unknown code", async () => {
      const created = await createDiscount(deps(), ctx(), body());
      await disableDiscount(deps(), ctx(), created.id, created.updatedAt);
      const error = await failure(enableDiscount(deps(), ctx(), created.id, created.updatedAt));
      expect([error?.statusCode, error?.data.code]).toEqual([409, "stale_version"]);
      expect(error?.data.current).toMatchObject({ enabled: false });
      expect((await failure(disableDiscount(deps(), ctx(), ZERO, iso(NOW))))?.statusCode).toBe(404);
    });

    it("works whether or not the code is used", async () => {
      const created = await createDiscount(deps(), ctx(), body());
      await factory().reservation({ discountCodeId: created.id, userId: await fx.user(), status: "consumed" });
      expect((await disableDiscount(deps(), ctx(), created.id, created.updatedAt)).enabled).toBe(false);
    });
  });

  describe("delete", () => {
    it("removes a never-used code and audits it", async () => {
      const created = await createDiscount(deps(), ctx(), body({ code: "GONE" }));
      await deleteDiscount(deps(), ctx(), created.id, created.updatedAt);
      expect(await fx.q("SELECT 1 FROM discount_codes WHERE id = $1", [created.id])).toEqual([]);
      const [, event] = await audits();
      expect(event).toMatchObject({ action: "discount.delete", entity_id: created.id });
      expect(event!.change_summary).toEqual({ code: "GONE", percentage: 20 });
    });

    for (const status of ["reserved", "consumed", "released"] as const) {
      it(`refuses a code with a ${status} reservation with 409 in_use, and keeps it`, async () => {
        const created = await createDiscount(deps(), ctx(), body());
        await factory().reservation({ discountCodeId: created.id, userId: await fx.user(), status });
        const error = await failure(deleteDiscount(deps(), ctx(), created.id, created.updatedAt));
        expect([error?.statusCode, error?.data.code]).toEqual([409, "in_use"]);
        expect(await fx.q("SELECT 1 FROM discount_codes WHERE id = $1", [created.id])).toHaveLength(1);
        expect((await audits()).map((e) => e.action)).toEqual(["discount.create"]);
      });
    }

    it("answers 409 stale_version for an old version and 404 for an unknown code", async () => {
      const created = await createDiscount(deps(), ctx(), body());
      await disableDiscount(deps(), ctx(), created.id, created.updatedAt);
      expect((await failure(deleteDiscount(deps(), ctx(), created.id, created.updatedAt)))?.data.code).toBe("stale_version");
      expect((await failure(deleteDiscount(deps(), ctx(), ZERO, iso(NOW))))?.statusCode).toBe(404);
    });

    it("rolls back when the audit event cannot be written", async () => {
      const created = await createDiscount(deps(), ctx(), body());
      await expect(deleteDiscount(deps(), { actorUserId: ZERO }, created.id, created.updatedAt)).rejects.toThrow();
      expect(await fx.q("SELECT 1 FROM discount_codes WHERE id = $1", [created.id])).toHaveLength(1);
    });
  });

  describe("concurrency", () => {
    /** One reservation the way checkout will make it: the used_count increment and the reservation row in one transaction. */
    async function reserveAtomically(codeId: string, userId: string, orderId: string) {
      const client = await (fx.db.$client as pg.Pool).connect();
      try {
        await client.query("BEGIN");
        await client.query("UPDATE discount_codes SET used_count = used_count + 1 WHERE id = $1", [codeId]);
        await client.query("INSERT INTO discount_reservations (discount_code_id, user_id, order_id, status) VALUES ($1, $2, $3, 'reserved')", [codeId, userId, orderId]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    }

    it("a limit change racing reservations never leaves usage above the limit: either the save is refused or the reservation fails its cap", async () => {
      for (let round = 0; round < 6; round += 1) {
        const created = await createDiscount(deps(), ctx(), body({ code: `RACE${round}`, maxRedemptions: 10 }));
        const f = factory();
        await f.reservation({ discountCodeId: created.id, userId: await fx.user() }); // used_count 1
        const shoppers = [await fx.user(), await fx.user()];
        const orders = await Promise.all(shoppers.map((userId) => createWalletFactory(fx.q).order(userId)));
        const results = await Promise.allSettled([
          saveDiscount(deps(), ctx(), created.id, saveBody(created, { maxRedemptions: 2 })),
          reserveAtomically(created.id, shoppers[0]!, orders[0]!.id),
          reserveAtomically(created.id, shoppers[1]!, orders[1]!.id),
        ]);
        const final = await row(created.id);
        const usedCount = Number(final.used_count);
        // The invariant the database guarantees: usage never exceeds the limit that is stored.
        expect(final.max_redemptions === null || usedCount <= Number(final.max_redemptions), `round ${round}: used ${usedCount} of ${final.max_redemptions}`).toBe(true);
        const saved = results[0]!.status === "fulfilled";
        const refused = results[0]!.status === "rejected" ? (results[0] as PromiseRejectedResult).reason : null;
        if (saved) expect(Number(final.max_redemptions)).toBe(2);
        else expect(refused).toMatchObject({ statusCode: 422, data: { code: "limit_below_usage" } });
        // A reservation that lost to the lowered cap fails on the CHECK, never silently over-books.
        for (const result of results.slice(1)) if (result.status === "rejected") expect((result.reason as { code?: string }).code).toBe("23514");
      }
    });
  });
});
