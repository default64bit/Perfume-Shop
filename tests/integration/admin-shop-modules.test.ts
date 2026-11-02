// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import {
  getCancellations,
  getCustomers,
  getDiscountsPromotions,
  getNewAccounts,
  getReviewsModule,
  getTopPerfumes,
  getWalletModule,
} from "../../server/services/admin-dashboard.service";
import type { AdminActor } from "../../server/services/authorization";
import { createAnalyticsCache } from "../../server/utils/analytics-cache";
import { createOrderFactory } from "../fixtures/order-factory";
import { createReviewFactory } from "../fixtures/review-factory";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Top perfumes, Customers, New accounts, Cancellations, Wallet, Discounts & promotions and Reviews
// (admin-analytics spec "Metric definitions"), on real PostgreSQL.
// Tehran is UTC+3:30: 11 Aban 1405 (2 Nov 2026) starts at 2026-11-01T20:30:00Z.
dbSuite("Dashboard shop modules", () => {
  const fx = useCatalogFixtures();
  const NOW = new Date("2026-11-02T10:30:00.000Z"); // 14:00 on 11 Aban
  const DAY10 = new Date("2026-11-01T09:00:00.000Z"); // 12:30 on 10 Aban
  const DAY11 = new Date("2026-11-02T06:00:00.000Z"); // 09:30 on 11 Aban
  const DAY9 = new Date("2026-10-31T09:00:00.000Z"); // 12:30 on 9 Aban
  const LONG_AGO = new Date("2026-08-01T09:00:00.000Z");
  const SCRATCH = [
    "wallet_holds",
    "wallet_ledger_entries",
    "wallet_accounts",
    "order_cancellation_requests",
    "reviews",
    "payment_reconciliation_cases",
    "payment_attempts",
    "payment_intents",
    "order_state_history",
    "order_items",
    "orders",
  ];
  afterEach(async () => {
    for (const table of SCRATCH) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  const actor = (...permissions: string[]): AdminActor => ({ userId: crypto.randomUUID(), permissions, isSuper: false, has: (key) => permissions.includes(key) });
  const factory = createOrderFactory((sql, params) => fx.q(sql, params));
  const wallet = createWalletFactory((sql, params) => fx.q(sql, params));
  const reviewFactory = createReviewFactory((sql, params) => fx.q(sql, params));
  const deps = (at = NOW, cache = createAnalyticsCache()) => ({ db: fx.db, cache, now: () => at });
  const brand = async () => fx.brand("Brand");

  /** An order of `quantity` bottles of an existing perfume, paid at `paidAt`. */
  async function sell(perfumeId: string, quantity: number, paidAt: Date, unitPriceToman = 1000) {
    const placed = await factory.order({ state: "delivered", paidAt, lines: [{ unitPriceToman, quantity }] });
    await fx.q("UPDATE order_items SET perfume_id = $1 WHERE order_id = $2", [perfumeId, placed.id]);
    return placed;
  }
  /** The move of a paid order to `cancelled`, recorded at `at`. */
  async function cancelled(orderId: string, at: Date) {
    await fx.q("UPDATE orders SET state = 'cancelled' WHERE id = $1", [orderId]);
    await fx.q("INSERT INTO order_state_history (order_id, from_state, to_state, actor_type, created_at) VALUES ($1,'paid','cancelled','system',$2)", [orderId, at]);
  }

  describe("top perfumes", () => {
    const top = (range = "last-30-days", who = actor("view-orders")) => getTopPerfumes(deps(), who, range);

    it("ranks perfumes by bottles sold, then Toman, and lists at most 5", async () => {
      const b = await brand();
      const made = [] as string[];
      for (const name of ["A", "B", "C", "D", "E", "F"]) made.push((await fx.perfume({ brandId: b, name })).id);
      await sell(made[0]!, 3, DAY10);
      await sell(made[1]!, 3, DAY10, 2000); // same bottles as A, more Toman
      await sell(made[2]!, 2, DAY10);
      await sell(made[3]!, 2, DAY11);
      await sell(made[4]!, 1, DAY11);
      await sell(made[5]!, 1, LONG_AGO); // outside the range
      const result = await top();
      expect(result.perfumes.map((entry) => entry.name.en)).toEqual(["B-en", "A-en", "C-en", "D-en", "E-en"]);
      expect(result.perfumes[0]).toMatchObject({ bottles: 3, netSalesToman: 6000, archived: false });
    });

    it("subtracts the bottles of paid orders cancelled in the range and drops a perfume left with none", async () => {
      const b = await brand();
      const a = (await fx.perfume({ brandId: b, name: "A" })).id;
      const c = (await fx.perfume({ brandId: b, name: "C" })).id;
      const first = await sell(a, 2, DAY10);
      await sell(a, 1, DAY11);
      const second = await sell(c, 2, DAY10);
      await cancelled(first.id, DAY11);
      await cancelled(second.id, DAY11);
      const result = await top("last-7-days");
      expect(result.perfumes).toEqual([expect.objectContaining({ name: { fa: "A-fa", en: "A-en" }, bottles: 1, netSalesToman: 1000 })]);
    });

    it("marks an archived perfume and shows its current name", async () => {
      const b = await brand();
      const archived = (await fx.perfume({ brandId: b, name: "Old", status: "archived" })).id;
      await sell(archived, 1, DAY11);
      await fx.q("UPDATE perfumes SET name_en = 'Renamed' WHERE id = $1", [archived]);
      const [entry] = (await top("today")).perfumes;
      expect(entry).toMatchObject({ archived: true, name: { en: "Renamed" } });
    });

    it("says nothing was sold with an empty list, and needs view-orders", async () => {
      expect((await top()).perfumes).toEqual([]);
      await expect(top("last-30-days", actor("view-users"))).rejects.toMatchObject({ statusCode: 403 });
    });
  });

  describe("customers", () => {
    const customers = (range = "last-30-days", who = actor("view-orders")) => getCustomers(deps(), who, range);

    it("counts new customers by first-ever paid order and the returning rate among buyers", async () => {
      const fresh = await fx.user();
      const loyal = await fx.user();
      const lapsed = await fx.user();
      const neverPaid = await fx.user();
      await factory.order({ userId: fresh, state: "paid", paidAt: DAY10 });
      await factory.order({ userId: fresh, state: "paid", paidAt: DAY11 }); // still one new customer
      await factory.order({ userId: loyal, state: "paid", paidAt: LONG_AGO });
      await factory.order({ userId: loyal, state: "paid", paidAt: DAY11 });
      await factory.order({ userId: lapsed, state: "paid", paidAt: LONG_AGO }); // bought before, not in the range
      await factory.order({ userId: neverPaid, state: "pending_payment" });
      const result = await customers("last-7-days");
      expect(result.newCustomers.current).toBe(1);
      expect(result.returningRate.current).toBe(50); // loyal out of loyal + fresh
    });

    it("compares with the previous period and shows no rate when nobody bought", async () => {
      const buyer = await fx.user();
      await factory.order({ userId: buyer, state: "paid", paidAt: DAY9 });
      const yesterday = await customers("yesterday");
      expect(yesterday.newCustomers).toEqual({ current: 0, previous: 1 });
      expect(yesterday.returningRate).toEqual({ current: null, previous: 0 });
    });

    it("counts a buyer whose only paid order was later cancelled as a customer", async () => {
      const buyer = await fx.user();
      const placed = await factory.order({ userId: buyer, state: "paid", paidAt: DAY10 });
      await cancelled(placed.id, DAY11);
      expect((await customers("last-7-days")).newCustomers.current).toBe(1);
    });

    it("needs view-orders", async () => {
      await expect(customers("last-30-days", actor("manage-discounts"))).rejects.toMatchObject({ statusCode: 403 });
    });
  });

  describe("new accounts", () => {
    const accounts = (range = "last-30-days", who = actor("view-users"), at = NOW) => getNewAccounts(deps(at), who, range);
    async function userAt(createdAt: Date) {
      const id = await fx.user();
      await fx.q("UPDATE users SET created_at = $2 WHERE id = $1", [id, createdAt]);
      return id;
    }

    it("counts accounts created in the range with the previous period, a zero-filled daily sparkline and the total now", async () => {
      await fx.q("UPDATE users SET created_at = $1", [new Date("2020-01-01T00:00:00.000Z")]);
      await userAt(DAY10);
      await userAt(DAY10);
      await userAt(DAY11);
      await userAt(DAY9);
      const result = await accounts("last-7-days");
      expect(result.newAccounts.current).toBe(4);
      expect(result.sparkline).toHaveLength(7);
      expect(result.sparkline.slice(-3)).toEqual([
        { day: "2026-10-31", count: 1 },
        { day: "2026-11-01", count: 2 },
        { day: "2026-11-02", count: 1 },
      ]);
      expect(result.sparkline[0]!.count).toBe(0);
      expect(result.totalAccounts).toBe(Number((await fx.q("SELECT count(*) AS n FROM users"))[0]!.n));
    });

    it("still draws a seven-day sparkline for a one-day range and compares with the day before", async () => {
      await fx.q("UPDATE users SET created_at = $1", [new Date("2020-01-01T00:00:00.000Z")]);
      await userAt(DAY10);
      await userAt(DAY9);
      await userAt(DAY9);
      const result = await accounts("yesterday");
      expect(result.newAccounts).toEqual({ current: 1, previous: 2 });
      expect(result.sparkline).toHaveLength(7);
      expect(result.sparkline.at(-1)).toEqual({ day: "2026-11-01", count: 1 });
    });

    it("shows 0 when no account was created", async () => {
      await fx.q("UPDATE users SET created_at = $1", [new Date("2020-01-01T00:00:00.000Z")]);
      const result = await accounts("today");
      expect(result.newAccounts).toEqual({ current: 0, previous: 0 });
      expect(result.sparkline.every((entry) => entry.count === 0)).toBe(true);
    });

    it("keeps the total live while the period is cached, and needs view-users", async () => {
      const cache = createAnalyticsCache();
      const first = await getNewAccounts(deps(NOW, cache), actor("view-users"), "last-30-days");
      await fx.user();
      const second = await getNewAccounts(deps(NOW, cache), actor("view-users"), "last-30-days");
      expect(second.totalAccounts).toBe(first.totalAccounts + 1);
      await expect(getNewAccounts(deps(NOW, cache), actor("view-orders"), "last-30-days")).rejects.toMatchObject({ statusCode: 403 });
    });
  });

  describe("cancellations", () => {
    const cancellations = (range = "last-30-days", who = actor("review-cancellation-requests")) => getCancellations(deps(), who, range);
    async function request(reason: string, createdAt: Date, status: "pending" | "approved" | "rejected" = "pending") {
      const placed = await factory.order({ state: "paid", paidAt: DAY10 });
      const id = await factory.cancellationRequest({ orderId: placed.id, reason, status });
      await fx.q("ALTER TABLE order_cancellation_requests DISABLE TRIGGER ALL");
      await fx.q("UPDATE order_cancellation_requests SET created_at = $2 WHERE id = $1", [id, createdAt]);
      await fx.q("ALTER TABLE order_cancellation_requests ENABLE TRIGGER ALL");
      return placed;
    }

    it("counts the requests created in the range, whatever their decision, and names the top reason", async () => {
      await request("changed_mind", DAY10);
      await request("wrong_details", DAY10, "approved");
      await request("wrong_details", DAY11, "rejected");
      await request("other", DAY9);
      const result = await cancellations("last-7-days");
      expect(result.requests.current).toBe(4);
      expect(result.topReason).toEqual({ reason: "wrong_details", count: 2 });
      const yesterday = await cancellations("yesterday");
      expect(yesterday.requests).toEqual({ current: 2, previous: 1 });
    });

    it("breaks a tie on the reason code", async () => {
      await request("other", DAY10);
      await request("changed_mind", DAY10);
      expect((await cancellations("yesterday")).topReason).toEqual({ reason: "changed_mind", count: 1 });
    });

    it("computes reversed orders over paid orders of the range, and shows no rate without a paid order", async () => {
      const keep = await factory.order({ state: "paid", paidAt: DAY10 });
      void keep;
      const reversed = await factory.order({ state: "paid", paidAt: DAY10 });
      await factory.order({ state: "paid", paidAt: DAY10 });
      await factory.order({ state: "paid", paidAt: DAY10 });
      await cancelled(reversed.id, DAY11);
      expect((await cancellations("last-7-days")).cancelledAfterPaymentRate.current).toBe(25);
      const none = await cancellations("today");
      expect(none.cancelledAfterPaymentRate.current).toBeNull();
      expect(none.topReason).toBeNull();
      expect(none.requests.current).toBe(0);
    });

    it("needs review-cancellation-requests", async () => {
      await expect(cancellations("last-30-days", actor("view-orders"))).rejects.toMatchObject({ statusCode: 403 });
    });
  });

  describe("wallet", () => {
    const walletModule = (range = "last-30-days", who = actor("view-wallet-transactions")) => getWalletModule(deps(), who, range);
    async function account(posted = 0) {
      return wallet.account({ userId: await wallet.user(), postedBalanceToman: posted });
    }

    it("shows money owed with the held part, and top-ups and spending separately for the range", async () => {
      const a = await account();
      const b = await account();
      await wallet.post({ accountId: a, type: "topup_credit", amountToman: 10_000, createdAt: DAY10 });
      await wallet.post({ accountId: a, type: "late_topup_credit", amountToman: 500, createdAt: DAY11 });
      await wallet.post({ accountId: a, type: "order_debit", amountToman: -3000, createdAt: DAY11 });
      await wallet.post({ accountId: b, type: "topup_credit", amountToman: 4000, createdAt: LONG_AGO });
      await wallet.post({ accountId: b, type: "refund_credit", amountToman: 700, createdAt: DAY10 }); // not a top-up
      await wallet.post({ accountId: b, type: "adjustment", amountToman: 900, createdAt: DAY10 }); // not a top-up
      await wallet.hold({ accountId: a, amountToman: 2000 });
      const result = await walletModule("last-7-days");
      expect(result.topUps.current).toBe(10_500);
      expect(result.spent.current).toBe(3000);
      expect(result.owedToman).toBe(10_000 + 500 - 3000 + 4000 + 700 + 900);
      expect(result.heldToman).toBe(2000);
    });

    it("compares with the previous period and shows 0 with no movement", async () => {
      const a = await account();
      await wallet.post({ accountId: a, type: "topup_credit", amountToman: 5000, createdAt: DAY9 });
      const result = await walletModule("yesterday");
      expect(result.topUps).toEqual({ current: 0, previous: 5000 });
      expect(result.spent).toEqual({ current: 0, previous: 0 });
    });

    it("keeps owed and held live while the flows are cached", async () => {
      const cache = createAnalyticsCache();
      const a = await account();
      const first = await getWalletModule(deps(NOW, cache), actor("view-wallet-transactions"), "last-30-days");
      await wallet.post({ accountId: a, type: "topup_credit", amountToman: 800, createdAt: DAY11 });
      const second = await getWalletModule(deps(NOW, cache), actor("view-wallet-transactions"), "last-30-days");
      expect(second.owedToman).toBe(first.owedToman + 800);
      expect(second.topUps.current).toBe(first.topUps.current); // cached
    });

    it("needs view-wallet-transactions", async () => {
      await expect(walletModule("last-30-days", actor("view-wallets"))).rejects.toMatchObject({ statusCode: 403 });
    });
  });

  describe("discounts and promotions", () => {
    const discounts = (range = "last-30-days", who = actor("manage-discounts")) => getDiscountsPromotions(deps(), who, range);
    async function paidWith(code: string | null, discountToman: number, paidAt: Date, promotionSavingsToman = 0) {
      const placed = await factory.order({ state: "paid", paidAt, lines: [{ unitPriceToman: 10_000 }] });
      if (code) {
        await fx.q(
          "UPDATE orders SET discount_code = $2, discount_percentage = 10, discount_qualifying_subtotal_toman = merchandise_subtotal_toman, discount_toman = $3, payable_total_toman = payable_total_toman - $3 WHERE id = $1",
          [placed.id, code, discountToman],
        );
      }
      if (promotionSavingsToman > 0) await fx.q("UPDATE orders SET list_subtotal_toman = list_subtotal_toman + $2, promotion_savings_toman = $2 WHERE id = $1", [placed.id, promotionSavingsToman]);
      return placed;
    }

    it("sums discount given and promotion savings of orders paid in the range", async () => {
      await paidWith("SPRING", 1000, DAY10, 200);
      await paidWith("SPRING", 1000, DAY11);
      await paidWith(null, 0, DAY11, 300);
      await paidWith("OLD", 5000, LONG_AGO, 900);
      const result = await discounts("last-7-days");
      expect(result.discountGiven.current).toBe(2000);
      expect(result.promotionSavings.current).toBe(500);
    });

    it("compares with the previous period", async () => {
      await paidWith("SPRING", 700, DAY9, 100);
      await paidWith("SPRING", 1000, DAY10);
      const result = await discounts("yesterday");
      expect(result.discountGiven).toEqual({ current: 1000, previous: 700 });
      expect(result.promotionSavings).toEqual({ current: 0, previous: 100 });
    });

    it("lists the 3 codes with the most paid redemptions, matching codes case-insensitively", async () => {
      for (const code of ["SPRING", "spring", "Spring"]) await paidWith(code, 100, DAY10);
      await paidWith("WINTER", 100, DAY10);
      await paidWith("WINTER", 100, DAY11);
      await paidWith("EID", 400, DAY10);
      await paidWith("AAA", 100, DAY10);
      const { topCodes } = await discounts("last-7-days");
      expect(topCodes.map((entry) => entry.redemptions)).toEqual([3, 2, 1]);
      expect(topCodes[0]!.code.toLowerCase()).toBe("spring");
      expect(topCodes[1]!.code).toBe("WINTER");
      expect(topCodes[2]!.code).toBe("EID"); // ties on redemptions go to the code with more discount given
    });

    it("shows 0 and an empty list with nothing paid, and needs manage-discounts", async () => {
      const result = await discounts("today");
      expect(result).toMatchObject({ discountGiven: { current: 0 }, promotionSavings: { current: 0 }, topCodes: [] });
      await expect(discounts("today", actor("view-orders"))).rejects.toMatchObject({ statusCode: 403 });
    });
  });

  describe("reviews", () => {
    const reviews = (range = "last-30-days", who = actor("moderate-reviews")) => getReviewsModule(deps(), who, range);

    it("averages verified reviews of the range with their count, to one decimal", async () => {
      const b = await brand();
      const p = (await fx.perfume({ brandId: b, name: "P" })).id;
      for (const ranking of [5, 4, 4]) await reviewFactory.review({ perfumeId: p, ranking, verifiedAt: DAY10 });
      await reviewFactory.review({ perfumeId: p, ranking: 1, status: "hidden", verifiedAt: DAY10 });
      await reviewFactory.review({ perfumeId: p, ranking: 1, status: "pending" });
      await reviewFactory.review({ perfumeId: p, ranking: 1, status: "rejected" });
      await reviewFactory.review({ perfumeId: p, ranking: 1, verifiedAt: LONG_AGO });
      const result = await reviews("last-7-days");
      expect(result.count).toBe(3);
      expect(result.average).toBe(4.3);
    });

    it("lists the latest 5 low rankings (1 and 2) of verified reviews only, newest first", async () => {
      const b = await brand();
      const p = (await fx.perfume({ brandId: b, name: "P" })).id;
      const at = (hours: number) => new Date(DAY10.getTime() + hours * 3_600_000);
      const ids = [] as string[];
      for (let i = 0; i < 6; i++) ids.push((await reviewFactory.review({ perfumeId: p, ranking: i % 2 === 0 ? 1 : 2, verifiedAt: at(i) })).id);
      await reviewFactory.review({ perfumeId: p, ranking: 3, verifiedAt: at(10) });
      await reviewFactory.review({ perfumeId: p, ranking: 1, status: "hidden", verifiedAt: at(11) });
      const { lowRankings } = await reviews("last-7-days");
      expect(lowRankings.map((entry) => entry.id)).toEqual([ids[5], ids[4], ids[3], ids[2], ids[1]]);
      expect(lowRankings[0]).toMatchObject({ ranking: 2, perfumeName: { fa: "P-fa", en: "P-en" } });
    });

    it("shows no average and an empty list without reviews, and needs moderate-reviews", async () => {
      expect(await reviews("today")).toMatchObject({ average: null, count: 0, lowRankings: [] });
      await expect(reviews("today", actor("view-orders"))).rejects.toMatchObject({ statusCode: 403 });
    });
  });

  it("checks the permission before the cache, for every module", async () => {
    const cache = createAnalyticsCache();
    await getTopPerfumes(deps(NOW, cache), actor("view-orders"), "last-30-days");
    await expect(getTopPerfumes(deps(NOW, cache), actor(), "last-30-days")).rejects.toMatchObject({ statusCode: 403 });
    await getDiscountsPromotions(deps(NOW, cache), actor("manage-discounts"), "last-30-days");
    await expect(getDiscountsPromotions(deps(NOW, cache), actor(), "last-30-days")).rejects.toMatchObject({ statusCode: 403 });
  });
});
