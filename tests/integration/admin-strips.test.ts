// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { getStrip } from "../../server/services/admin-strips.service";
import type { AdminActor } from "../../server/services/authorization";
import { createAnalyticsCache } from "../../server/utils/analytics-cache";
import { createOrderFactory } from "../fixtures/order-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The Orders and Users analytics strips (admin-analytics spec "Analytics strips on admin pages", "API contract"), on real
// PostgreSQL. Tehran is UTC+3:30: 2 Nov 2026 10:30 UTC is 14:00 that day, so today began at 20:30 UTC the day before and
// "yesterday at the same time" ends at 10:00 UTC on 1 Nov.
dbSuite("analytics strips", () => {
  const fx = useCatalogFixtures();
  const NOW = new Date("2026-11-02T10:30:00.000Z");
  const at = (iso: string) => new Date(iso);
  const SCRATCH = ["order_state_history", "order_items", "orders", "user_roles", "roles"];
  afterEach(async () => {
    for (const table of SCRATCH) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
    await fx.q("DELETE FROM users WHERE phone_e164 LIKE '+98912%'");
  });

  const actor = (...permissions: string[]): AdminActor => ({ userId: crypto.randomUUID(), permissions, isSuper: false, has: (key) => permissions.includes(key) });
  const factory = createOrderFactory((sql, params) => fx.q(sql, params));
  const get = (key: string, who: AdminActor, cache = createAnalyticsCache()) => getStrip({ db: fx.db, cache, now: () => NOW }, who, key);
  const figures = async (key: string, who: AdminActor) => Object.fromEntries((await get(key, who)).figures.map((figure) => [figure.key, figure]));
  const paid = (total: number, paidAt: Date) => factory.order({ state: "paid", paidAt, deliveryChargeToman: 0, lines: [{ unitPriceToman: total }] });
  const history = (orderId: string, from: string, to: string, when: Date) =>
    fx.q("INSERT INTO order_state_history (order_id, from_state, to_state, actor_type, created_at) VALUES ($1,$2,$3,'system',$4)", [orderId, from, to, when]);

  it("needs only the page's own permission, checked before the cache, and 404s an unknown key", async () => {
    const cache = createAnalyticsCache();
    await get("orders", actor("view-orders"), cache);
    await expect(get("orders", actor("view-analytics"), cache)).rejects.toMatchObject({ statusCode: 403 });
    await expect(get("orders", actor("view-users"), cache)).rejects.toMatchObject({ statusCode: 403 });
    await get("users", actor("view-users"), cache);
    await expect(get("users", actor("view-analytics", "view-orders"), cache)).rejects.toMatchObject({ statusCode: 403 });
    await expect(get("reviews", actor("view-analytics"))).rejects.toMatchObject({ statusCode: 403 });
    await expect(get("nope", actor("view-orders"))).rejects.toMatchObject({ statusCode: 404 });
  });

  it("Orders: a fresh shop shows zeros and a median with nothing to measure", async () => {
    const strip = await get("orders", actor("view-orders"));
    expect(strip.strip).toBe("orders");
    expect(strip.figures.map((figure) => [figure.key, figure.window, figure.value])).toEqual([
      ["netSales", "today", 0],
      ["paidOrders", "today", 0],
      ["awaitingProcessing", "now", 0],
      ["medianHoursToShip", "last-30-days", null],
    ]);
  });

  it("Orders: Net sales and Paid orders are today's against yesterday at the same time; Awaiting processing is the Paid state now", async () => {
    await paid(1000, at("2026-11-02T09:30:00Z")); // today
    const cancelled = await paid(300, at("2026-11-02T08:00:00Z")); // today, then reversed today
    await history(cancelled.id, "paid", "cancelled", at("2026-11-02T09:00:00Z"));
    await paid(400, at("2026-11-01T09:00:00Z")); // yesterday, before the same time of day
    await paid(900, at("2026-11-01T15:00:00Z")); // yesterday, after it
    await paid(5000, at("2026-10-20T09:00:00Z")); // long ago
    const result = await figures("orders", actor("view-orders"));
    expect(result.netSales).toMatchObject({ kind: "money", window: "today", value: 1000 + 300 - 300 - 0, previous: 400 });
    expect(result.paidOrders).toMatchObject({ value: 2, previous: 1 });
    // The state of every order was set by the factory: the five paid orders are all still in state `paid`.
    expect(result.awaitingProcessing).toMatchObject({ window: "now", value: 5, previous: null });
  });

  it("Orders: the 'now' figure is read live while the period figures come from the cache", async () => {
    const cache = createAnalyticsCache();
    const who = actor("view-orders");
    expect((await get("orders", who, cache)).figures[2]!.value).toBe(0);
    await paid(1000, at("2026-11-02T09:30:00Z"));
    const again = (await get("orders", who, cache)).figures;
    expect(again[2]!.value).toBe(1);
    expect(again[0]!.value).toBe(0); // cached for 60 s
  });

  it("Orders: the median hours from paid to shipped over the last 30 days, with the 30 days before it", async () => {
    for (const [paidAt, hours] of [["2026-10-25T00:00:00Z", 10], ["2026-10-26T00:00:00Z", 20], ["2026-10-27T00:00:00Z", 40]] as const) {
      const order = await paid(100, at(paidAt));
      await history(order.id, "processing", "shipped", new Date(at(paidAt).getTime() + hours * 3_600_000));
    }
    const old = await paid(100, at("2026-09-20T00:00:00Z"));
    await history(old.id, "processing", "shipped", at("2026-09-20T05:00:00Z"));
    const median = (await figures("orders", actor("view-orders"))).medianHoursToShip!;
    expect(median).toMatchObject({ kind: "hours", window: "last-30-days", value: 20, previous: 5 });
  });

  it("Users: a fresh shop shows zeros and a sparkline of 30 days", async () => {
    const result = await figures("users", actor("view-users"));
    expect(result.newAccounts).toMatchObject({ window: "last-30-days", value: 0, previous: 0 });
    expect(result.newAccounts!.sparkline).toHaveLength(30);
    expect(["totalAccounts", "disabledAccounts", "admins"].map((key) => [result[key]!.window, result[key]!.value, result[key]!.previous])).toEqual([["now", 0, null], ["now", 0, null], ["now", 0, null]]);
  });

  it("Users: new accounts per day with the change base, and the totals, disabled and admins now", async () => {
    const created = async (when: string, status: "active" | "disabled" = "active") => {
      const id = await fx.user(status);
      await fx.q("UPDATE users SET created_at = $2 WHERE id = $1", [id, at(when)]);
      return id;
    };
    const admin = await created("2026-11-02T08:00:00Z");
    await created("2026-11-02T09:00:00Z");
    await created("2026-10-15T09:00:00Z", "disabled");
    await created("2026-09-25T09:00:00Z"); // in the 30 days before
    await created("2026-06-01T09:00:00Z"); // long ago
    const role = (await fx.q("INSERT INTO roles (name) VALUES ('strip-role') RETURNING id"))[0]!.id as string;
    await fx.q("INSERT INTO user_roles (user_id, role_id) VALUES ($1,$2)", [admin, role]);
    const result = await figures("users", actor("view-users"));
    expect(result.newAccounts).toMatchObject({ value: 3, previous: 1 });
    expect(result.newAccounts!.sparkline!.at(-1)).toBe(2); // today
    expect(result.newAccounts!.sparkline!.reduce((sum, n) => sum + n, 0)).toBe(3);
    expect(result.totalAccounts!.value).toBe(5);
    expect(result.disabledAccounts!.value).toBe(1);
    expect(result.admins!.value).toBe(1);
  });
});
