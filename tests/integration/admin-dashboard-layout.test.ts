// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { getDashboard, resetDashboardArrangement, saveChartStyle, saveDashboardArrangement, saveModuleRange } from "../../server/services/admin-dashboard.service";
import type { AdminActor } from "../../server/services/authorization";
import { defaultLayout, type DashboardLayoutEntry } from "../../shared/utils/dashboard-layout";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The Dashboard layout and Chart style writes (admin-dashboard spec "Dashboard layout storage", "Customize mode", API
// contract), on real PostgreSQL: the strict save, the hidden-module merge, the version check that keeps two devices from
// both winning, Reset keeping ranges and style, and the Chart style saved at once.
dbSuite("admin dashboard layout", () => {
  const fx = useCatalogFixtures();
  afterEach(async () => {
    await fx.q("DELETE FROM admin_dashboard_preferences");
  });

  let phones = 0;
  /** An admin with the given keys, backed by a real user row (the preferences row references it). */
  async function admin(...permissions: string[]): Promise<AdminActor> {
    phones += 1;
    const userId = (await fx.q("INSERT INTO users (phone_e164, phone_verified_at) VALUES ($1, now()) RETURNING id", [`+98913${String(7000000 + phones)}`]))[0].id as string;
    return { userId, permissions, isSuper: false, has: (key) => permissions.includes(key) };
  }
  const entry = (key: string, width: DashboardLayoutEntry["width"] = "half", fill = false): DashboardLayoutEntry => ({ key, width, fill });
  const ATTENTION = entry("needs-attention", "full");
  const ORDERS = ["view-orders", "moderate-reviews"];
  const save = (who: AdminActor, modules: unknown, expectedUpdatedAt: unknown = null) => saveDashboardArrangement({ db: fx.db }, who, { modules, expectedUpdatedAt });
  const read = (who: AdminActor) => getDashboard({ db: fx.db }, who);
  const stored = async (who: AdminActor) => (await fx.q("SELECT arrangement, arrangement_updated_at, chart_style, ranges FROM admin_dashboard_preferences WHERE admin_user_id = $1", [who.userId]))[0];

  describe("Chart style", () => {
    it("saves at once, creating the row with every other default and leaving the arrangement null", async () => {
      const who = await admin(...ORDERS);
      expect(await saveChartStyle({ db: fx.db }, who, "glow")).toEqual({ chartStyle: "glow" });
      expect((await read(who)).chartStyle).toBe("glow");
      expect(await stored(who)).toMatchObject({ arrangement: null, arrangement_updated_at: null, chart_style: "glow", ranges: {} });
      expect((await read(who)).isDefault).toBe(true);
    });

    it("is last write wins, back to Soft included", async () => {
      const who = await admin(...ORDERS);
      await saveChartStyle({ db: fx.db }, who, "glow");
      await saveChartStyle({ db: fx.db }, who, "soft");
      expect((await read(who)).chartStyle).toBe("soft");
    });

    it("saves Pro like any other style", async () => {
      const who = await admin(...ORDERS);
      await saveChartStyle({ db: fx.db }, who, "pro");
      expect((await read(who)).chartStyle).toBe("pro");
    });

    it.each(["neon", "", 3, null, undefined, "PRO"])("answers 422 for %j", async (style) => {
      const who = await admin(...ORDERS);
      await expect(saveChartStyle({ db: fx.db }, who, style)).rejects.toMatchObject({ statusCode: 422, data: { code: "invalid_chart_style" } });
      expect(await stored(who)).toBeUndefined();
    });

    it("never touches the arrangement, its version or the ranges, nor another admin's row", async () => {
      const who = await admin(...ORDERS);
      const other = await admin(...ORDERS);
      await save(who, [ATTENTION, entry("reviews", "full")]);
      await saveModuleRange({ db: fx.db }, who, "reviews", "today");
      await save(other, [ATTENTION]);
      const before = await stored(who);
      await saveChartStyle({ db: fx.db }, who, "glow");
      const after = await stored(who);
      expect(after).toMatchObject({ arrangement: before!.arrangement, ranges: before!.ranges, chart_style: "glow" });
      expect(new Date(after!.arrangement_updated_at as string).getTime()).toBe(new Date(before!.arrangement_updated_at as string).getTime());
      expect((await read(other)).chartStyle).toBe("soft");
    });

    it("is kept by Reset to default", async () => {
      const who = await admin(...ORDERS);
      await saveChartStyle({ db: fx.db }, who, "glow");
      const version = (await save(who, [ATTENTION, entry("reviews")])).arrangementUpdatedAt;
      const result = await resetDashboardArrangement({ db: fx.db }, who, version);
      expect(result).toMatchObject({ chartStyle: "glow", isDefault: true });
    });
  });

  describe("Save", () => {
    it("creates the row on a first save with the remaining modules, and isDefault becomes false", async () => {
      const who = await admin(...ORDERS);
      const defaults = (await read(who)).modules;
      expect((await read(who)).isDefault).toBe(true);
      const result = await save(who, defaults.filter((module) => module.key !== "reviews"));
      expect(result.isDefault).toBe(false);
      expect(result.modules.map((module) => module.key)).not.toContain("reviews");
      expect(result.arrangementUpdatedAt).toMatch(/^\d{4}-\d\d-\d\dT.*Z$/);
      expect(((await stored(who))!.arrangement as { version: number; modules: unknown[] }).version).toBe(1);
    });

    it("saves order, width and Fill, and a later save with the new version succeeds", async () => {
      const who = await admin(...ORDERS);
      const first = await save(who, [ATTENTION, entry("reviews", "full", true), entry("sales-summary", "third")]);
      expect(first.modules).toEqual([ATTENTION, entry("reviews", "full", true), entry("sales-summary", "third")]);
      const second = await save(who, [ATTENTION, entry("sales-summary", "half")], first.arrangementUpdatedAt);
      expect(second.modules).toEqual([ATTENTION, entry("sales-summary", "half")]);
      expect(second.arrangementUpdatedAt).not.toBeNull();
    });

    it.each([
      ["an unknown key", [ATTENTION, entry("nope")]],
      ["a duplicate", [ATTENTION, entry("reviews"), entry("reviews")]],
      ["a width the module does not allow", [ATTENTION, entry("sales-trend", "third")]],
      ["Needs attention missing", [entry("reviews")]],
      ["Needs attention not first", [entry("reviews"), ATTENTION]],
      ["more than twelve entries", Array.from({ length: 13 }, () => ATTENTION)],
      ["a range on an entry", [ATTENTION, { key: "reviews", width: "half", fill: false, range: "today" }]],
      ["a list that is not a list", "modules"],
      ["a missing list", undefined],
    ])("answers 422 invalid_layout for %s and stores nothing", async (_name, modules) => {
      const who = await admin(...ORDERS);
      await expect(save(who, modules)).rejects.toMatchObject({ statusCode: 422, data: { code: "invalid_layout" } });
      expect(await stored(who)).toBeUndefined();
    });

    it.each(["yesterday", 7, "2026-13-45T00:00:00.000Z"])("answers 422 invalid_layout for a version that is %j", async (version) => {
      const who = await admin(...ORDERS);
      await expect(save(who, [ATTENTION], version)).rejects.toMatchObject({ statusCode: 422, data: { code: "invalid_layout" } });
    });

    it("answers 409 stale_layout when another device saved first, and the first save stays", async () => {
      const who = await admin(...ORDERS);
      const loaded = (await read(who)).arrangementUpdatedAt; // both devices opened Customize on this
      const phone = await save(who, [ATTENTION, entry("reviews", "full")], loaded);
      await expect(save(who, [ATTENTION, entry("sales-summary", "third")], loaded)).rejects.toMatchObject({ statusCode: 409, data: { code: "stale_layout" } });
      expect((await read(who)).modules).toEqual(phone.modules);
      // Load latest, then the laptop's save with the new version goes through.
      expect((await save(who, [ATTENTION, entry("sales-summary", "third")], phone.arrangementUpdatedAt)).modules).toHaveLength(2);
    });

    it("answers 409 when the client thinks nothing was ever saved but something was, and when it names a version nothing has", async () => {
      const who = await admin(...ORDERS);
      const saved = await save(who, [ATTENTION]);
      await expect(save(who, [ATTENTION], null)).rejects.toMatchObject({ statusCode: 409 });
      await expect(save(who, [ATTENTION], new Date(Date.parse(saved.arrangementUpdatedAt!) + 1000).toISOString())).rejects.toMatchObject({ statusCode: 409 });
    });

    it("lets exactly one of two simultaneous saves with the same version win", async () => {
      const who = await admin(...ORDERS);
      const results = await Promise.allSettled([save(who, [ATTENTION, entry("reviews")]), save(who, [ATTENTION, entry("sales-summary", "third")])]);
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      const lost = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
      expect(lost.reason).toMatchObject({ statusCode: 409, data: { code: "stale_layout" } });
      const again = await admin(...ORDERS);
      const first = (await save(again, [ATTENTION])).arrangementUpdatedAt;
      const second = await Promise.allSettled([save(again, [ATTENTION, entry("reviews")], first), save(again, [ATTENTION, entry("sales-summary", "third")], first)]);
      expect(second.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    });

    it("never touches another admin's row", async () => {
      const who = await admin(...ORDERS);
      const other = await admin(...ORDERS);
      await save(who, [ATTENTION, entry("reviews", "full")]);
      expect((await read(other)).isDefault).toBe(true);
      expect(await stored(other)).toBeUndefined();
    });

    it("accepts an admin who sees no Needs attention row, keeping Needs attention first in the stored document", async () => {
      const who = await admin("view-users");
      const result = await save(who, [entry("new-accounts", "third")]);
      expect(result.modules).toEqual([entry("new-accounts", "third")]);
      expect(((await stored(who))!.arrangement as { modules: DashboardLayoutEntry[] }).modules.map((module) => module.key)).toEqual(["new-accounts"]);
    });
  });

  describe("modules the admin can't see", () => {
    it("keeps a hidden module after the visible ones, and brings it back at the end with its stored width, Fill and range", async () => {
      const who = await admin("view-orders", "moderate-reviews", "view-wallet-transactions");
      const first = await save(who, [ATTENTION, entry("sales-summary", "third"), entry("wallet", "half", true), entry("reviews", "full"), entry("sales-trend", "full")]);
      await saveModuleRange({ db: fx.db }, who, "wallet", "yesterday");
      expect(first.modules.map((module) => module.key)).toEqual(["needs-attention", "sales-summary", "wallet", "reviews", "sales-trend"]);

      // The admin loses the key: the module is omitted on read, and a new order is saved without it.
      const reduced: AdminActor = { ...who, permissions: ORDERS, has: (key) => ORDERS.includes(key) };
      const omitted = await read(reduced);
      expect(omitted.modules.map((module) => module.key)).toEqual(["needs-attention", "sales-summary", "reviews", "sales-trend"]);
      expect(omitted.ranges).not.toHaveProperty("wallet");
      const reordered = await saveDashboardArrangement({ db: fx.db }, reduced, { modules: [ATTENTION, entry("sales-trend", "full"), entry("reviews", "full"), entry("sales-summary", "third")], expectedUpdatedAt: omitted.arrangementUpdatedAt });
      expect(reordered.modules.map((module) => module.key)).toEqual(["needs-attention", "sales-trend", "reviews", "sales-summary"]);
      expect(((await stored(who))!.arrangement as { modules: DashboardLayoutEntry[] }).modules.map((module) => module.key)).toEqual(["needs-attention", "sales-trend", "reviews", "sales-summary", "wallet"]);

      // The key comes back: Wallet reappears at the end of the visible list, as it was stored.
      const regained = await read(who);
      expect(regained.modules.at(-1)).toEqual(entry("wallet", "half", true));
      expect(regained.ranges.wallet).toBe("yesterday");
    });

    it("keeps a submitted module whose permission was just removed, without rejecting the save", async () => {
      const who = await admin(...ORDERS);
      const result = await save(who, [ATTENTION, entry("reviews"), entry("wallet", "third")]);
      expect(result.modules.map((module) => module.key)).toEqual(["needs-attention", "reviews"]);
      expect(((await stored(who))!.arrangement as { modules: DashboardLayoutEntry[] }).modules.map((module) => module.key)).toEqual(["needs-attention", "reviews", "wallet"]);
    });
  });

  describe("Reset to default", () => {
    it("sets the arrangement to null and keeps the ranges, so the module still shows its chosen range", async () => {
      const who = await admin(...ORDERS);
      await saveModuleRange({ db: fx.db }, who, "sales-summary", "yesterday");
      const saved = await save(who, [ATTENTION, entry("reviews", "full")]);
      expect(saved.isDefault).toBe(false);
      const result = await resetDashboardArrangement({ db: fx.db }, who, saved.arrangementUpdatedAt);
      expect(result.isDefault).toBe(true);
      expect(result.modules).toEqual((await read(await admin(...ORDERS))).modules);
      expect(result.ranges["sales-summary"]).toBe("yesterday");
      expect((await stored(who))!.arrangement).toBeNull();
    });

    it("moves the version, so another device's draft is stale afterwards", async () => {
      const who = await admin(...ORDERS);
      const saved = await save(who, [ATTENTION]);
      const reset = await resetDashboardArrangement({ db: fx.db }, who, saved.arrangementUpdatedAt);
      expect(reset.arrangementUpdatedAt).not.toBeNull();
      await expect(save(who, [ATTENTION, entry("reviews")], saved.arrangementUpdatedAt)).rejects.toMatchObject({ statusCode: 409 });
      await expect(resetDashboardArrangement({ db: fx.db }, who, saved.arrangementUpdatedAt)).rejects.toMatchObject({ statusCode: 409, data: { code: "stale_layout" } });
    });

    it("answers 422 for a malformed version", async () => {
      const who = await admin(...ORDERS);
      await expect(resetDashboardArrangement({ db: fx.db }, who, "later")).rejects.toMatchObject({ statusCode: 422, data: { code: "invalid_layout" } });
    });
  });

  describe("a range change during a draft", () => {
    it("is saved at once, leaves the version alone, and a later Save of the draft does not conflict", async () => {
      const who = await admin(...ORDERS);
      const first = await save(who, defaultLayout().filter((module) => module.key !== "top-perfumes" && module.key !== "customers"));
      // The admin opens Customize (version v1), moves two modules, then changes a range.
      await saveModuleRange({ db: fx.db }, who, "sales-summary", "yesterday");
      const afterRange = await read(who);
      expect(afterRange.arrangementUpdatedAt).toBe(first.arrangementUpdatedAt);
      expect(afterRange.ranges["sales-summary"]).toBe("yesterday");
      const draft = [ATTENTION, entry("sales-trend", "full"), entry("sales-summary", "third")];
      const saved = await save(who, draft, first.arrangementUpdatedAt);
      expect(saved.modules).toEqual(draft);
      expect(saved.ranges["sales-summary"]).toBe("yesterday");
    });
  });
});
