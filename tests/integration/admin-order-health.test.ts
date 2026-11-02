// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { getOrderPipeline, getPaymentHealth } from "../../server/services/admin-dashboard.service";
import type { AdminActor } from "../../server/services/authorization";
import { createAnalyticsCache } from "../../server/utils/analytics-cache";
import { createOrderFactory } from "../fixtures/order-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Order pipeline and Payment health (admin-analytics spec "Orders and fulfilment", "Payments"), on real PostgreSQL.
// Tehran is UTC+3:30: 11 Aban 1405 (2 Nov 2026) starts at 2026-11-01T20:30:00Z.
dbSuite("order pipeline and payment health", () => {
  const fx = useCatalogFixtures();
  const NOW = new Date("2026-11-02T10:30:00.000Z"); // 14:00 on 11 Aban
  const DAY10 = new Date("2026-11-01T09:00:00.000Z"); // 12:30 on 10 Aban
  const DAY11 = new Date("2026-11-02T06:00:00.000Z"); // 09:30 on 11 Aban
  const SCRATCH = ["payment_reconciliation_cases", "payment_attempts", "payment_intents", "order_state_history", "order_items", "orders"];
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
  const pipeline = (range = "last-30-days", who = seller(), at = NOW, cache = createAnalyticsCache()) => getOrderPipeline({ db: fx.db, cache, now: () => at }, who, range);
  const health = (range = "today", who = seller(), at = NOW, cache = createAnalyticsCache()) => getPaymentHealth({ db: fx.db, cache, now: () => at }, who, range);
  const countOf = (result: Awaited<ReturnType<typeof pipeline>>, state: string) => result.statuses.find((entry) => entry.state === state)!.count;

  /** An order shipped `hours` after it was paid, the move to `shipped` recorded at `shippedAt`. */
  async function shipped(paidAt: Date, shippedAt: Date) {
    const placed = await factory.order({ state: "shipped", paidAt });
    await fx.q("INSERT INTO order_state_history (order_id, from_state, to_state, actor_type, created_at) VALUES ($1,'processing','shipped','system',$2)", [placed.id, shippedAt]);
    return placed;
  }
  const hoursAfter = (date: Date, hours: number) => new Date(date.getTime() + hours * 3_600_000);

  describe("order pipeline", () => {
    it("counts orders in every state, with 0 for an empty one", async () => {
      await factory.order({ state: "paid" });
      await factory.order({ state: "paid" });
      await factory.order({ state: "processing" });
      await factory.order({ state: "pending_payment" });
      const result = await pipeline();
      expect(result.statuses.map((entry) => entry.state)).toEqual(["pending_payment", "paid", "processing", "shipped", "delivered", "expired", "cancelled", "refunded"]);
      expect(countOf(result, "paid")).toBe(2);
      expect(countOf(result, "processing")).toBe(1);
      expect(countOf(result, "pending_payment")).toBe(1);
      expect(countOf(result, "refunded")).toBe(0);
    });

    it("reports the oldest order still in state paid, and none when no order waits", async () => {
      expect((await pipeline()).oldestPaidAt).toBeNull();
      await factory.order({ state: "paid", paidAt: DAY11 });
      await factory.order({ state: "paid", paidAt: DAY10 });
      await factory.order({ state: "processing", paidAt: new Date("2026-10-01T00:00:00.000Z") }); // processed: not unprocessed
      expect((await pipeline()).oldestPaidAt).toBe(DAY10.toISOString());
    });

    it("takes the median hours from paid to shipped over orders shipped in the range, and rounds it to one decimal", async () => {
      await shipped(DAY10, hoursAfter(DAY10, 2));
      await shipped(DAY10, hoursAfter(DAY10, 5));
      await shipped(DAY10, hoursAfter(DAY10, 10.75));
      await shipped(new Date("2026-09-01T00:00:00.000Z"), new Date("2026-09-03T00:00:00.000Z")); // shipped outside the range
      expect((await pipeline("last-7-days")).medianHoursToShip.current).toBe(5);
      await shipped(DAY10, hoursAfter(DAY10, 6.2));
      expect((await pipeline("yesterday")).medianHoursToShip.current).toBe(5.6); // between 5 and 6.2, to one decimal
    });

    it("counts an order once even when it moved to shipped twice, and ignores a shipped order that was never paid", async () => {
      const placed = await shipped(DAY10, hoursAfter(DAY10, 4));
      await fx.q("INSERT INTO order_state_history (order_id, from_state, to_state, actor_type, created_at) VALUES ($1,'shipped','shipped','system',$2)", [placed.id, hoursAfter(DAY10, 30)]);
      expect((await pipeline("last-7-days")).medianHoursToShip.current).toBe(4);
    });

    it("compares the median with the previous period", async () => {
      const day9 = new Date("2026-10-31T09:00:00.000Z"); // 12:30 on 9 Aban
      await shipped(day9, hoursAfter(day9, 8));
      await shipped(DAY10, hoursAfter(DAY10, 1)); // shipped at 13:30 on 10 Aban, before the 14:00 the comparison stops at
      expect((await pipeline("yesterday")).medianHoursToShip).toEqual({ current: 1, previous: 8 });
      expect((await pipeline("today")).medianHoursToShip).toEqual({ current: null, previous: 1 });
    });

    it("shows no median when nothing shipped in the range", async () => {
      await factory.order({ state: "paid" });
      const result = await pipeline("today");
      expect(result.medianHoursToShip).toEqual({ current: null, previous: null });
    });

    it("keeps the now figures live while the median is cached", async () => {
      let clock = NOW.getTime();
      const cache = createAnalyticsCache(() => clock);
      await shipped(DAY10, hoursAfter(DAY10, 2));
      const first = await pipeline("last-7-days", seller(), new Date(clock), cache);
      expect(first.medianHoursToShip.current).toBe(2);
      expect(countOf(first, "paid")).toBe(0);
      await factory.order({ state: "paid", paidAt: DAY11 });
      await shipped(DAY10, hoursAfter(DAY10, 8));
      clock += 5_000;
      const second = await pipeline("last-7-days", seller(), new Date(clock), cache);
      expect(countOf(second, "paid")).toBe(1); // live
      expect(second.oldestPaidAt).toBe(DAY11.toISOString());
      expect(second.medianHoursToShip.current).toBe(2); // cached
    });

    it("refuses an admin without view-orders and falls back to the default range for an unknown one", async () => {
      await expect(pipeline("last-30-days", actor("view-users"))).rejects.toMatchObject({ statusCode: 403 });
      expect((await pipeline("nonsense")).range).toBe("last-30-days");
      expect((await pipeline("this-year")).range).toBe("last-30-days");
    });
  });

  describe("payment health", () => {
    it("shows — (null) for both rates when there is nothing to measure, never 0%", async () => {
      const result = await health("today");
      expect(result.completionRate).toEqual({ current: null, previous: null });
      expect(result.gatewaySuccessRate).toEqual({ current: null, previous: null });
    });

    it("measures completion over orders created in the range: paid ÷ (paid + expired + cancelled before payment), pending left out", async () => {
      await factory.order({ state: "paid", createdAt: DAY11, paidAt: DAY11 });
      await factory.order({ state: "expired", createdAt: DAY11 });
      await factory.order({ state: "cancelled", createdAt: DAY11, paidAt: null });
      await factory.order({ state: "pending_payment", createdAt: DAY11 });
      await factory.order({ state: "paid", createdAt: DAY10, paidAt: DAY10 }); // created yesterday
      expect((await health("today")).completionRate.current).toBe(33.3);
      expect((await health("today")).completionRate.previous).toBe(100);
    });

    it("counts an order cancelled after payment as paid and leaves a pending one out", async () => {
      await factory.order({ state: "cancelled", createdAt: DAY11, paidAt: DAY11 });
      await factory.order({ state: "pending_payment", createdAt: DAY11 });
      expect((await health("today")).completionRate.current).toBe(100);
    });

    it("shows no rate when the only order in the range is still pending", async () => {
      await factory.order({ state: "pending_payment", createdAt: DAY11 });
      expect((await health("today")).completionRate.current).toBeNull();
    });

    async function attempt(options: { status: string; redirectedAt?: Date | null; intentStatus?: "open" | "settled" | "expired" | "cancelled"; kind?: "order" | "wallet_topup"; sequence?: number; intentId?: string; callbackAt?: Date | null }) {
      let intentId = options.intentId;
      if (!intentId) {
        if (options.kind === "wallet_topup") {
          const user = await factory.user();
          intentId = (await fx.q("INSERT INTO payment_intents (kind, user_id, amount_toman, locale, status, deadline_at) VALUES ('wallet_topup',$1,1000,'fa',$2,now()) RETURNING id", [user, options.intentStatus ?? "open"]))[0]!.id as string;
        } else {
          const placed = await factory.order({ state: "pending_payment" });
          intentId = await factory.orderIntent({ orderId: placed.id, status: options.intentStatus ?? "open" });
        }
      }
      const succeeded = options.status === "succeeded";
      await fx.q(
        `INSERT INTO payment_attempts (intent_id, provider, sequence, idempotency_key, status, is_current, authority, amount_toman, redirected_at, callback_received_at, verified_at, provider_reference)
         VALUES ($1,'zarinpal',$2,$3,$4,$5,$6,1000,$7,$8,$9,$10)`,
        [intentId, options.sequence ?? 1, `k-${crypto.randomUUID()}`, options.status, options.status !== "superseded", `A${crypto.randomUUID().replaceAll("-", "")}`, options.redirectedAt === undefined ? DAY11 : options.redirectedAt, options.callbackAt ?? null, succeeded ? DAY11 : null, succeeded ? `ref-${crypto.randomUUID()}` : null],
      );
      return intentId;
    }

    it("counts succeeded over finished order attempts, with failed, cancelled and expired attempts as failures", async () => {
      await attempt({ status: "succeeded", intentStatus: "settled" });
      await attempt({ status: "failed" });
      await attempt({ status: "cancelled" });
      await attempt({ status: "expired", intentStatus: "expired" });
      expect((await health("today")).gatewaySuccessRate.current).toBe(25);
    });

    it("counts an abandoned attempt as failed: redirected with no callback when its order expired or was cancelled", async () => {
      await attempt({ status: "succeeded", intentStatus: "settled" });
      await attempt({ status: "redirected", intentStatus: "expired" });
      await attempt({ status: "redirected", intentStatus: "cancelled" });
      expect((await health("today")).gatewaySuccessRate.current).toBe(33.3);
    });

    it("counts the attempt an ending superseded as abandoned, but not one superseded by a later redirect", async () => {
      const endedIntent = await attempt({ status: "superseded", intentStatus: "expired", sequence: 1 }); // last attempt, ended with no callback: abandoned
      expect(endedIntent).toBeTruthy();
      const retried = await attempt({ status: "superseded", intentStatus: "open", sequence: 1 });
      await attempt({ status: "redirected", intentStatus: "open", sequence: 2, intentId: retried }); // a later redirect supersedes the first: excluded, and the second is still open
      const result = await health("today");
      expect(result.gatewaySuccessRate.current).toBe(0); // one finished attempt, a failure
    });

    it("excludes still-open, unknown, never-redirected and wallet top-up attempts", async () => {
      await attempt({ status: "redirected", intentStatus: "open" });
      await attempt({ status: "unknown", intentStatus: "expired" });
      await attempt({ status: "created", redirectedAt: null });
      await attempt({ status: "failed", kind: "wallet_topup" });
      await attempt({ status: "succeeded", intentStatus: "settled", kind: "wallet_topup" });
      expect((await health("today")).gatewaySuccessRate).toEqual({ current: null, previous: null });
    });

    it("dates an attempt by its redirect and compares with the previous period in points", async () => {
      await attempt({ status: "succeeded", intentStatus: "settled", redirectedAt: DAY11 });
      await attempt({ status: "failed", redirectedAt: DAY11 });
      await attempt({ status: "succeeded", intentStatus: "settled", redirectedAt: DAY10 });
      const result = await health("today");
      expect(result.gatewaySuccessRate).toEqual({ current: 50, previous: 100 });
    });

    it("refuses an admin without view-orders, serves from the cache for 60 s and falls back to the default range", async () => {
      await expect(health("today", actor("view-users"))).rejects.toMatchObject({ statusCode: 403 });
      expect((await health("nonsense")).range).toBe("last-7-days");
      let clock = NOW.getTime();
      const cache = createAnalyticsCache(() => clock);
      const run = () => health("today", seller(), new Date(clock), cache);
      expect((await run()).completionRate.current).toBeNull();
      await factory.order({ state: "paid", createdAt: DAY11, paidAt: DAY11 });
      clock += 59_000;
      expect((await run()).completionRate.current).toBeNull();
      clock += 2_000;
      expect((await run()).completionRate.current).toBe(100);
    });
  });

  it("ships the index on payment attempts (redirected at)", async () => {
    const rows = await fx.q("SELECT indexdef FROM pg_indexes WHERE tablename = 'payment_attempts' AND indexname = 'payment_attempts_redirected_at_idx'");
    expect(rows[0]?.indexdef).toContain("(redirected_at, ");
  });
});
