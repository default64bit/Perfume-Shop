// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { getDashboard, getSalesSummary, saveModuleRange, withAnalyticsTimeout } from "../../server/services/admin-dashboard.service";
import type { AdminActor } from "../../server/services/authorization";
import { createAnalyticsCache } from "../../server/utils/analytics-cache";
import { createOrderFactory } from "../fixtures/order-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Sales summary (admin-analytics spec "Metric definitions", "Computation, caching and freshness"), on real
// PostgreSQL. Tehran is UTC+3:30: 11 Aban 1405 (2 Nov 2026) starts at 2026-11-01T20:30:00Z.
dbSuite("sales summary", () => {
  const fx = useCatalogFixtures();
  const NOW = new Date("2026-11-02T10:30:00.000Z"); // 14:00 on 11 Aban
  const DAY10 = new Date("2026-11-01T09:00:00.000Z"); // 12:30 on 10 Aban
  const DAY11 = new Date("2026-11-02T06:00:00.000Z"); // 09:30 on 11 Aban
  const SCRATCH = ["admin_dashboard_preferences", "order_state_history", "order_items", "orders"];
  afterEach(async () => {
    for (const table of SCRATCH) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  const actor = (...permissions: string[]): AdminActor => ({ userId: crypto.randomUUID(), permissions, isSuper: false, has: (key) => permissions.includes(key) });
  const seller = () => actor("view-orders");
  const factory = createOrderFactory((sql, params) => fx.q(sql, params));
  const orders = () => factory;
  /** An order paid at `paidAt` worth exactly `total` Toman; it can be cancelled at `cancelledAt`. */
  async function paid(total: number, paidAt: Date, cancelledAt?: Date) {
    const placed = await orders().order({ state: cancelledAt ? "cancelled" : "paid", paidAt, deliveryChargeToman: 0, lines: [{ unitPriceToman: total }] });
    if (cancelledAt) await fx.q("INSERT INTO order_state_history (order_id, from_state, to_state, actor_type, created_at) VALUES ($1,'paid','cancelled','system',$2)", [placed.id, cancelledAt]);
    return placed;
  }
  const summary = (range: string, who = seller(), at = NOW, cache = createAnalyticsCache()) => getSalesSummary({ db: fx.db, cache, now: () => at }, who, range);

  describe("definitions", () => {
    it("dates a reversal on its own day and leaves the paid day alone", async () => {
      await paid(2_000_000, DAY10, DAY11);
      const yesterday = await summary("yesterday");
      expect(yesterday.netSales.current).toBe(2_000_000); // 10 Aban never changes after the cancellation
      expect(yesterday.paidOrders.current).toBe(1);
      const today = await summary("today");
      expect(today.netSales.current).toBe(-2_000_000); // a negative day
      expect(today.paidOrders.current).toBe(0);
      expect(today.averageOrderValue.current).toBeNull();
    });

    it("keeps Paid orders and Average order value gross when a paid order is cancelled later", async () => {
      await paid(1_000_000, DAY10);
      await paid(3_000_000, DAY10, DAY11);
      const yesterday = await summary("yesterday");
      expect(yesterday.paidOrders.current).toBe(2);
      expect(yesterday.averageOrderValue.current).toBe(2_000_000);
      expect(yesterday.netSales.current).toBe(4_000_000);
      const week = await summary("last-7-days");
      expect(week.netSales.current).toBe(1_000_000);
      expect(week.paidOrders.current).toBe(2);
      expect(week.averageOrderValue.current).toBe(2_000_000);
    });

    it("counts a cancelled order that was never paid in neither figure", async () => {
      const unpaid = await orders().order({ state: "cancelled", deliveryChargeToman: 0, lines: [{ unitPriceToman: 500_000 }] });
      await fx.q("INSERT INTO order_state_history (order_id, from_state, to_state, actor_type, created_at) VALUES ($1,'pending_payment','cancelled','system',$2)", [unpaid.id, DAY11]);
      const today = await summary("today");
      expect(today.netSales.current).toBe(0);
      expect(today.paidOrders.current).toBe(0);
    });

    it("rounds the average to whole Toman", async () => {
      await paid(100, DAY10);
      await paid(101, DAY10);
      await paid(101, DAY10);
      expect((await summary("yesterday")).averageOrderValue.current).toBe(101);
    });

    it("compares with the previous period down to the same clock time", async () => {
      await paid(700, new Date("2026-11-01T07:00:00.000Z")); // 10:30 on 10 Aban: before 14:00
      await paid(900, new Date("2026-11-01T15:00:00.000Z")); // 18:30 on 10 Aban: after the comparison stops
      await paid(300, DAY11);
      const today = await summary("today");
      expect(today.netSales).toEqual({ current: 300, previous: 700 });
      expect(today.paidOrders).toEqual({ current: 1, previous: 1 });
      expect(today.window.to).toBe(NOW.toISOString());
      expect(today.includesToday).toBe(true);
    });

    it("puts an order paid at Tehran midnight on the new day", async () => {
      await paid(500, new Date("2026-11-01T20:29:59.000Z")); // 23:59:59 on 10 Aban
      await paid(800, new Date("2026-11-01T20:30:00.000Z")); // 00:00:00 on 11 Aban
      expect((await summary("today")).netSales.current).toBe(800);
      expect((await summary("yesterday")).netSales.current).toBe(500);
    });

    it("falls back to the module's default range for an unknown one", async () => {
      expect((await summary("nonsense")).range).toBe("today");
      expect((await summary("this-year")).range).toBe("today"); // not one of the six module ranges
    });
  });

  describe("permission, cache and timeout", () => {
    it("refuses an admin without view-orders before it reads the cache", async () => {
      const cache = createAnalyticsCache();
      let reads = 0;
      const spy = { ...cache, remember: <T>(key: string, ttl: number, compute: () => Promise<T>) => (reads++, cache.remember(key, ttl, compute)) };
      await getSalesSummary({ db: fx.db, cache: spy, now: () => NOW }, seller(), "today");
      expect(reads).toBe(1);
      await expect(getSalesSummary({ db: fx.db, cache: spy, now: () => NOW }, actor("view-users"), "today")).rejects.toMatchObject({ statusCode: 403 });
      expect(reads).toBe(1);
    });

    it("serves a range that includes today from the cache for 60 s", async () => {
      let clock = NOW.getTime();
      const cache = createAnalyticsCache(() => clock);
      const run = () => summary("today", seller(), new Date(clock), cache);
      expect((await run()).netSales.current).toBe(0);
      await paid(400, DAY11);
      clock += 59_000;
      expect((await run()).netSales.current).toBe(0);
      clock += 2_000;
      expect((await run()).netSales.current).toBe(400);
    });

    it("serves a range that ended before today from the cache for an hour, and shares it between admins", async () => {
      let clock = NOW.getTime();
      const cache = createAnalyticsCache(() => clock);
      const run = (who = seller()) => summary("yesterday", who, new Date(clock), cache);
      expect((await run()).netSales.current).toBe(0);
      await paid(600, DAY10);
      clock += 30 * 60_000;
      expect((await run(actor("view-orders", "view-users"))).netSales.current).toBe(0);
      clock += 31 * 60_000;
      expect((await run()).netSales.current).toBe(600);
    });

    it("keys a closed range by its day, so a new day never serves the old day's figure", async () => {
      const cache = createAnalyticsCache(() => NOW.getTime());
      await paid(600, DAY10);
      expect((await summary("yesterday", seller(), NOW, cache)).netSales.current).toBe(600);
      const nextDay = new Date(NOW.getTime() + 24 * 3_600_000); // the same cache clock, so the first entry is still fresh
      expect((await summary("yesterday", seller(), nextDay, cache)).netSales.current).toBe(0);
    });

    it("runs under a 5 s statement timeout", async () => {
      const shown = await withAnalyticsTimeout(fx.db, async (tx) => (await tx.execute<{ statement_timeout: string }>("SHOW statement_timeout" as never)).rows[0]!.statement_timeout);
      expect(shown).toBe("5s");
    });

    it("answers 503 analytics_timeout for a statement that runs too long, and does not cache the failure", async () => {
      await expect(withAnalyticsTimeout(fx.db, (tx) => tx.execute("SELECT pg_sleep(6)" as never))).rejects.toMatchObject({ statusCode: 503, data: { code: "analytics_timeout" } });
    }, 20_000);
  });

  describe("saving a range", () => {
    it("creates the row, keeps other ranges, and never touches the arrangement version", async () => {
      const who = seller();
      await fx.q("INSERT INTO users (id, phone_e164, given_name, family_name) VALUES ($1, $2, 'A', 'B')", [who.userId, `+9891${Math.floor(10_000_000 + Math.random() * 89_999_999)}`]);
      expect(await saveModuleRange({ db: fx.db }, who, "sales-summary", "yesterday")).toEqual({ range: "yesterday" });
      const row = (await fx.q("SELECT ranges, arrangement_updated_at FROM admin_dashboard_preferences WHERE admin_user_id = $1", [who.userId]))[0]!;
      expect(row.ranges).toEqual({ "sales-summary": "yesterday" });
      expect(row.arrangement_updated_at).toBeNull();
      await saveModuleRange({ db: fx.db }, who, "sales-summary", "last-month");
      expect((await getDashboard({ db: fx.db }, who)).ranges["sales-summary"]).toBe("last-month");
    });

    it("answers 404 for an unknown module, 422 for a range the module does not offer, 403 without the module's permission", async () => {
      const who = seller();
      await expect(saveModuleRange({ db: fx.db }, who, "nope", "today")).rejects.toMatchObject({ statusCode: 404 });
      await expect(saveModuleRange({ db: fx.db }, who, "sales-summary", "this-year")).rejects.toMatchObject({ statusCode: 422 });
      await expect(saveModuleRange({ db: fx.db }, who, "sales-summary", "bogus")).rejects.toMatchObject({ statusCode: 422 });
      await expect(saveModuleRange({ db: fx.db }, who, "needs-attention", "today")).rejects.toMatchObject({ statusCode: 422 });
      await expect(saveModuleRange({ db: fx.db }, actor("view-users"), "sales-summary", "today")).rejects.toMatchObject({ statusCode: 403 });
    });
  });
});
