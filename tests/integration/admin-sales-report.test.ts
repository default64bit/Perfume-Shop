// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { getReport, getSalesReport } from "../../server/services/admin-reports.service";
import type { AdminActor } from "../../server/services/authorization";
import { createAnalyticsCache } from "../../server/utils/analytics-cache";
import { createOrderFactory } from "../fixtures/order-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The Sales report (admin-analytics spec "Report contents", "Reports permissions", "API contract"), on real PostgreSQL.
// Tehran is UTC+3:30: 11 Aban 1405 (2 Nov 2026) starts at 2026-11-01T20:30:00Z.
dbSuite("sales report", () => {
  const fx = useCatalogFixtures();
  const NOW = new Date("2026-11-02T10:30:00.000Z"); // 14:00 on 2 Nov (Tehran)
  const SCRATCH = ["order_state_history", "order_items", "orders"];
  afterEach(async () => {
    for (const table of SCRATCH) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  const actor = (...permissions: string[]): AdminActor => ({ userId: crypto.randomUUID(), permissions, isSuper: false, has: (key) => permissions.includes(key) });
  const analyst = () => actor("view-analytics", "view-orders");
  const factory = createOrderFactory((sql, params) => fx.q(sql, params));
  const report = (query: Record<string, unknown> = {}, who = analyst(), at = NOW, cache = createAnalyticsCache()) => getSalesReport({ db: fx.db, cache, now: () => at }, who, query);
  async function paid(total: number, paidAt: Date, cancelledAt?: Date, sizeMl = 50) {
    const placed = await factory.order({ state: cancelledAt ? "cancelled" : "paid", paidAt, deliveryChargeToman: 0, lines: [{ unitPriceToman: total, sizeMl }] });
    if (cancelledAt) await fx.q("INSERT INTO order_state_history (order_id, from_state, to_state, actor_type, created_at) VALUES ($1,'paid','cancelled','system',$2)", [placed.id, cancelledAt]);
    return placed;
  }

  it("needs view-analytics and the report's own key, checked before the cache is read", async () => {
    const cache = createAnalyticsCache();
    await report({}, analyst(), NOW, cache);
    await expect(report({}, actor("view-orders"), NOW, cache)).rejects.toMatchObject({ statusCode: 403 });
    await expect(report({}, actor("view-analytics"), NOW, cache)).rejects.toMatchObject({ statusCode: 403 });
    await expect(getReport({ db: fx.db, now: () => NOW }, analyst(), "reviews", {})).rejects.toMatchObject({ statusCode: 404 });
  });

  it("opens on Last 30 days, daily, today last and unfinished, and falls back for an unknown range or bucket", async () => {
    const result = await report({ range: "nonsense", by: "year" });
    expect(result.range).toBe("last-30-days");
    expect(result.bucketSize).toBe("day");
    expect(result.buckets).toHaveLength(30);
    expect(result.buckets.at(-1)).toMatchObject({ to: "2026-11-02", partial: true });
    expect(result.includesToday).toBe(true);
    expect(result.figures.netSales).toEqual({ current: 0, previous: 0 });
    expect(result.figures.averageOrderValue).toEqual({ current: null, previous: null });
  });

  it("totals the four headline figures with the previous period, and a bucket total equals Net sales", async () => {
    await paid(1_000, new Date("2026-11-01T09:00:00.000Z"));
    await paid(3_000, new Date("2026-10-30T09:00:00.000Z"), new Date("2026-11-01T09:00:00.000Z"));
    await paid(500, new Date("2026-10-01T09:00:00.000Z")); // in the previous 30 days
    const result = await report();
    expect(result.figures.netSales).toEqual({ current: 1_000, previous: 500 });
    expect(result.figures.paidOrders).toEqual({ current: 2, previous: 1 });
    expect(result.figures.averageOrderValue).toEqual({ current: 2_000, previous: 500 });
    expect(result.figures.reversedOrders).toEqual({ current: 1, previous: 0 });
    expect(result.buckets.reduce((sum, bucket) => sum + bucket.netSales, 0)).toBe(result.figures.netSales.current);
    expect(result.previousBuckets.reduce((sum, bucket) => sum + bucket.netSales, 0)).toBe(result.figures.netSales.previous);
    expect(result.previousBuckets).toHaveLength(30);
  });

  it("splits paid, reversals and net into merchandise, delivery and gift wrap", async () => {
    const order = await paid(1_000, new Date("2026-11-01T09:00:00.000Z"));
    await fx.q("UPDATE orders SET delivery_charge_toman = 200, gift_wrap_selected = true, gift_wrap_fee_toman = 50, payable_total_toman = 1250 WHERE id = $1", [order.id]);
    await paid(400, new Date("2026-10-30T09:00:00.000Z"), new Date("2026-11-01T09:00:00.000Z"));
    const result = await report();
    expect(result.split.paid).toEqual({ merchandise: 1_400, delivery: 200, giftWrap: 50, total: 1_650 });
    expect(result.split.reversals).toEqual({ merchandise: 400, delivery: 0, giftWrap: 0, total: 400 });
    expect(result.split.net).toEqual({ merchandise: 1_000, delivery: 200, giftWrap: 50, total: 1_250 });
  });

  it("groups net sales by bottle size, brand and province (a sale reversed in the same range nets to nothing), and lists the provinces with no sales", async () => {
    await paid(1_000, new Date("2026-11-01T09:00:00.000Z"), undefined, 50);
    await paid(2_000, new Date("2026-11-01T10:00:00.000Z"), undefined, 100);
    await paid(600, new Date("2026-10-30T09:00:00.000Z"), new Date("2026-11-01T11:00:00.000Z"), 100);
    const result = await report();
    expect(result.sizes).toEqual([
      { sizeMl: 100, netSales: 2_000, bottles: 1 },
      { sizeMl: 50, netSales: 1_000, bottles: 1 },
    ]);
    expect(result.brands.map((brand) => brand.netSales)).toEqual([2_000, 1_000]);
    expect(result.provinces.sold).toEqual([{ key: "tehran", netSales: 3_000, paidOrders: 3 }]);
    expect(result.provinces.noSales).toHaveLength(30);
    expect(result.provinces.noSales).not.toContain("tehran");
  });

  it("answers a custom range with the same number of days before it, 422 when it is invalid, and weekly buckets when asked", async () => {
    const result = await report({ from: "2026-09-01", to: "2026-10-31", by: "week" });
    expect(result.range).toBe("custom");
    expect(result.period).toEqual({ from: "2026-09-01", to: "2026-10-31" });
    expect(result.previousPeriod).toEqual({ from: "2026-07-02", to: "2026-08-31" });
    expect(result.bucketSize).toBe("week");
    for (const query of [{ from: "2026-09-01", to: "2026-11-03" }, { from: "2026-10-05", to: "2026-10-01" }, { from: "2020-01-01", to: "2026-10-01" }, { from: "nope", to: "2026-10-01" }, { from: "2026-10-01" }]) {
      await expect(report(query)).rejects.toMatchObject({ statusCode: 422 });
    }
  });

  it("offers only sizes that suit the range: a 120-day range cannot be daily and is automatic instead", async () => {
    expect((await report({ range: "last-90-days", by: "month" })).bucketSize).toBe("month");
    expect((await report({ range: "today", by: "week" })).bucketSize).toBe("day");
    expect((await report({ range: "last-30-days", by: "month" })).bucketSize).toBe("day");
  });
});
