// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { getSalesSummary, getSalesTrend } from "../../server/services/admin-dashboard.service";
import type { AdminActor } from "../../server/services/authorization";
import { createAnalyticsCache } from "../../server/utils/analytics-cache";
import { createOrderFactory } from "../fixtures/order-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Sales trend (admin-dashboard spec "Modules", admin-analytics spec "Business calendar and ranges"), on real
// PostgreSQL. Tehran is UTC+3:30: 11 Aban 1405 (2 Nov 2026) starts at 2026-11-01T20:30:00Z.
dbSuite("sales trend", () => {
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
  const factory = createOrderFactory((sql, params) => fx.q(sql, params));
  const trend = (range = "last-7-days", who = actor("view-orders"), at = NOW, cache = createAnalyticsCache()) => getSalesTrend({ db: fx.db, cache, now: () => at }, who, range);
  async function paid(total: number, paidAt: Date, cancelledAt?: Date) {
    const placed = await factory.order({ state: cancelledAt ? "cancelled" : "paid", paidAt, deliveryChargeToman: 0, lines: [{ unitPriceToman: total }] });
    if (cancelledAt) await fx.q("INSERT INTO order_state_history (order_id, from_state, to_state, actor_type, created_at) VALUES ($1,'paid','cancelled','system',$2)", [placed.id, cancelledAt]);
    return placed;
  }
  const day = (result: Awaited<ReturnType<typeof trend>>, iso: string) => result.buckets.find((bucket) => bucket.from === iso)!;

  it("returns one daily bucket per Tehran day of the range, today last and unfinished, with zeros for empty days", async () => {
    const result = await trend("last-7-days");
    expect(result.bucketSize).toBe("day");
    expect(result.buckets.map((bucket) => bucket.from)).toEqual(["2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02"]);
    expect(result.buckets.map((bucket) => bucket.partial)).toEqual([false, false, false, false, false, false, true]);
    expect(result.buckets.every((bucket) => bucket.netSales === 0 && bucket.paidOrders === 0)).toBe(true);
    expect(result.totalNetSales).toBe(0);
  });

  it("puts a sale on the Tehran day it was paid, whatever the UTC date", async () => {
    await paid(500, new Date("2026-11-01T20:29:59.000Z")); // 23:59:59 on 1 Nov
    await paid(800, new Date("2026-11-01T20:30:00.000Z")); // 00:00:00 on 2 Nov
    const result = await trend();
    expect(day(result, "2026-11-01")).toMatchObject({ netSales: 500, paidOrders: 1 });
    expect(day(result, "2026-11-02")).toMatchObject({ netSales: 800, paidOrders: 1 });
  });

  it("draws a reversal on its own day, below zero when it exceeds that day's sales, and never changes the paid day", async () => {
    await paid(2_000_000, new Date("2026-10-30T09:00:00.000Z"), new Date("2026-11-01T09:00:00.000Z"));
    const result = await trend();
    expect(day(result, "2026-10-30")).toMatchObject({ netSales: 2_000_000, paidOrders: 1 });
    expect(day(result, "2026-11-01")).toMatchObject({ netSales: -2_000_000, paidOrders: 0 });
    expect(result.totalNetSales).toBe(0);
  });

  it("adds up to the Sales summary's Net sales for the same range", async () => {
    await paid(1_000, new Date("2026-10-29T09:00:00.000Z"));
    await paid(3_000, new Date("2026-10-30T09:00:00.000Z"), new Date("2026-11-01T09:00:00.000Z"));
    await paid(700, new Date("2026-11-02T06:00:00.000Z"));
    const summary = await getSalesSummary({ db: fx.db, cache: createAnalyticsCache(), now: () => NOW }, actor("view-orders"), "last-7-days");
    expect((await trend("last-7-days")).totalNetSales).toBe(summary.netSales.current);
  });

  it("covers a Jalali month in full for Last month, none of it unfinished", async () => {
    const result = await trend("last-month"); // 1 to 30 Mehr 1405: 23 Sep to 22 Oct 2026
    expect(result.buckets).toHaveLength(30);
    expect(result.buckets[0]!.from).toBe("2026-09-23");
    expect(result.buckets.at(-1)!.to).toBe("2026-10-22");
    expect(result.buckets.some((bucket) => bucket.partial)).toBe(false);
    expect(result.includesToday).toBe(false);
  });

  it("refuses an admin without view-orders before it reads the cache, and falls back to the default for an unoffered range", async () => {
    await expect(trend("last-7-days", actor("view-users"))).rejects.toMatchObject({ statusCode: 403 });
    expect((await trend("today")).range).toBe("last-30-days");
    expect((await trend("nonsense")).range).toBe("last-30-days");
  });

  it("serves a range that includes today from the cache for 60 s", async () => {
    let clock = NOW.getTime();
    const cache = createAnalyticsCache(() => clock);
    const run = () => trend("last-7-days", actor("view-orders"), new Date(clock), cache);
    expect((await run()).totalNetSales).toBe(0);
    await paid(400, new Date("2026-11-02T06:00:00.000Z"));
    clock += 59_000;
    expect((await run()).totalNetSales).toBe(0);
    clock += 2_000;
    expect((await run()).totalNetSales).toBe(400);
  });
});
