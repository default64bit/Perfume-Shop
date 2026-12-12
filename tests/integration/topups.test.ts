// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMockGatewayState, createMockPaymentProvider } from "../../server/payments/mock-provider";
import type { InitiateRequest, InitiateResult, PaymentProvider } from "../../server/payments/types";
import { continueTopup, createTopup, type TopupDeps } from "../../server/services/topups.service";
import { getWallet } from "../../server/services/wallet.service";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for starting and continuing wallet top-ups (wallet spec "The top-up
// lifecycle", payments spec "shared redirect rule").
dbSuite("wallet top-ups", () => {
  const fx = useCatalogFixtures();
  const CALLBACK = "https://shop.test/api/v1/payments/callback/mock";
  const T0 = new Date("2026-10-23T12:00:00.000Z");
  let clock: Date;
  let failing: Set<number>;
  let calls: InitiateRequest[];
  let provider: PaymentProvider;
  let gateway: ReturnType<typeof createMockGatewayState>;

  /** The mock adapter, except that chosen calls (counted from 1) fail the way a refused or unreachable gateway does. */
  function scripted(): PaymentProvider {
    gateway = createMockGatewayState();
    const inner = createMockPaymentProvider(gateway);
    let n = 0;
    return {
      ...inner,
      name: "mock",
      async initiate(request): Promise<InitiateResult> {
        calls.push(request);
        n += 1;
        if (failing.has(n)) return { ok: false, provider: "mock", diagnostic: "timeout" };
        return inner.initiate(request);
      },
    };
  }
  beforeEach(() => {
    clock = T0;
    failing = new Set();
    calls = [];
    provider = scripted();
  });
  afterEach(async () => {
    for (const table of ["payment_reconciliation_cases", "payment_attempts", "payment_intents", "wallet_accounts"]) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  const deps = (): TopupDeps => ({ db: fx.db, provider, callbackUrl: CALLBACK, now: () => clock });
  const create = (userId: string, amountToman = 150_000, locale: "fa" | "en" = "fa") => createTopup({ userId, amountToman, locale }, deps());
  const proceed = (userId: string, intentId: string) => continueTopup({ userId, intentId }, { ...deps(), payment: deps });
  const advance = (minutes: number) => {
    clock = new Date(clock.getTime() + minutes * 60_000);
  };
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string; retryAfter?: number; fieldErrors?: Record<string, string[]> } }) => error);
  const intentRow = async (id: string) => (await fx.q("SELECT * FROM payment_intents WHERE id = $1", [id]))[0];
  const attempts = (intentId: string) => fx.q("SELECT * FROM payment_attempts WHERE intent_id = $1 ORDER BY sequence", [intentId]);
  const minutes = (n: number) => new Date(T0.getTime() + n * 60_000);
  const count = async (sql: string, params: unknown[] = []) => Number((await fx.q(sql, params))[0].count);

  describe("creating", () => {
    it("creates the intent and the first attempt, starts the payment and counts one redirect with the 25-minute deadline", async () => {
      const userId = await fx.user();
      const result = await create(userId, 150_000, "en");
      expect(result.redirectUrl).toMatch(/^https:\/\/shop\.test\/dev\/mock-gateway\/MOCK-/);
      const intent = await intentRow(result.id);
      expect(intent).toMatchObject({ kind: "wallet_topup", user_id: userId, order_id: null, amount_toman: "150000", locale: "en", status: "open", redirect_count: 1 });
      expect(intent.created_at).toEqual(T0);
      expect(intent.deadline_at).toEqual(minutes(25));
      const [attempt, ...rest] = await attempts(result.id);
      expect(rest).toEqual([]);
      expect(attempt).toMatchObject({ provider: "mock", sequence: 1, status: "redirected", is_current: true, idempotency_key: `topup:${result.id}:1`, amount_toman: "150000" });
      expect(attempt.authority).toMatch(/^MOCK-/);
      expect(result.redirectUrl.endsWith(attempt.authority)).toBe(true);
    });

    it("asks the provider with the intent, the attempt, the integer amount, the server's callback URL and a locale description", async () => {
      const userId = await fx.user();
      const { id } = await create(userId, 5_000, "fa");
      const [attempt] = await attempts(id);
      expect(calls).toEqual([{ intentId: id, attemptId: attempt.id, amountToman: 5_000, callbackUrl: CALLBACK, description: "شارژ کیف پول" }]);
      await create(userId, 5_000, "en");
      expect(calls[1]!.description).toBe("Wallet top-up");
    });

    it("never creates a wallet row or any ledger entry", async () => {
      const userId = await fx.user();
      await create(userId);
      expect(await count("SELECT count(*) FROM wallet_accounts")).toBe(0);
      expect(await count("SELECT count(*) FROM wallet_ledger_entries")).toBe(0);
    });

    it.each([
      [0, "too_small"],
      [1, "too_small"],
      [50, "too_small"],
      [999, "too_small"],
      [-5, "too_small"],
      [100_000_001, "too_large"],
    ])("refuses %s Toman as %s without creating anything or calling the provider", async (amountToman, code) => {
      const userId = await fx.user();
      expect(await failure(create(userId, amountToman))).toMatchObject({ statusCode: 400, data: { code: "validation_failed", fieldErrors: { amountToman: [code] } } });
      expect(await count("SELECT count(*) FROM payment_intents")).toBe(0);
      expect(calls).toHaveLength(0);
    });

    it("accepts exactly the adapter's limits", async () => {
      const userId = await fx.user();
      await expect(create(userId, 1_000)).resolves.toBeDefined();
      await expect(create(userId, 100_000_000)).resolves.toBeDefined();
    });

    it("enforces a simulated provider's lowered ceiling and agrees with the wallet read", async () => {
      const userId = await fx.user();
      const loweredState = createMockGatewayState();
      const lowered = createMockPaymentProvider(loweredState, undefined, { maxToman: 50_000 });
      const topupLimits = { minToman: lowered.capabilities.minAmountToman, maxToman: lowered.capabilities.maxAmountToman };
      const read = await getWallet({ db: fx.db, userId, now: () => clock, topupLimits });
      expect(read.topupLimits).toEqual({ minToman: 1_000, maxToman: 50_000 });

      const createLowered = (amountToman: number) => createTopup({ userId, amountToman, locale: "fa" }, { db: fx.db, provider: lowered, callbackUrl: CALLBACK, now: () => clock });
      for (const [amount, code] of [
        [0, "too_small"],
        [1, "too_small"],
        [50, "too_small"],
        [999, "too_small"],
        [50_001, "too_large"],
      ] as const) {
        expect(await failure(createLowered(amount))).toMatchObject({ statusCode: 400, data: { code: "validation_failed", fieldErrors: { amountToman: [code] } } });
      }
      expect(await count("SELECT count(*) FROM payment_intents")).toBe(0);
      expect(loweredState.payments.size).toBe(0);

      await expect(createLowered(1_000)).resolves.toBeDefined();
      await expect(createLowered(50_000)).resolves.toBeDefined();
    });
  });

  describe("the open cap", () => {
    it("allows three open top-ups and refuses a fourth, creating nothing", async () => {
      const userId = await fx.user();
      for (let i = 0; i < 3; i += 1) await create(userId);
      expect(await failure(create(userId))).toMatchObject({ statusCode: 409, data: { code: "topup_open_limit" } });
      expect(await count("SELECT count(*) FROM payment_intents WHERE user_id = $1", [userId])).toBe(3);
      expect(calls).toHaveLength(3);
    });

    it("does not count settled, cancelled, expired or past-deadline top-ups, nor another user's", async () => {
      const f = createWalletFactory(fx.q);
      const [userId, other] = [await fx.user(), await fx.user()];
      for (const status of ["settled", "cancelled", "expired"] as const) await f.intent({ userId, status, locale: "fa", deadlineAt: minutes(10) });
      await f.intent({ userId, status: "open", deadlineAt: minutes(-1) }); // open, but its deadline has passed
      for (let i = 0; i < 3; i += 1) await f.intent({ userId: other, deadlineAt: minutes(10) });
      for (let i = 0; i < 3; i += 1) await expect(create(userId), `create ${i + 1}`).resolves.toBeDefined();
      expect(await failure(create(userId))).toMatchObject({ data: { code: "topup_open_limit" } });
    });

    it("counts only top-ups, not order payments", async () => {
      const f = createWalletFactory(fx.q);
      const userId = await fx.user();
      for (let i = 0; i < 3; i += 1) await f.intent({ userId, kind: "order", deadlineAt: minutes(10) });
      await expect(create(userId)).resolves.toBeDefined();
    });

    it("frees a place when an open top-up passes its deadline", async () => {
      const userId = await fx.user();
      for (let i = 0; i < 3; i += 1) await create(userId);
      expect(await failure(create(userId))).toMatchObject({ data: { code: "topup_open_limit" } });
      advance(26); // every deadline was created + 25 minutes
      await expect(create(userId)).resolves.toBeDefined();
    });

    it("holds under concurrent creates: from empty, eight parallel requests create exactly three", async () => {
      const userId = await fx.user();
      const results = await Promise.all(Array.from({ length: 8 }, () => failure(create(userId))));
      expect(results.filter((result) => result === null)).toHaveLength(3);
      expect(results.filter((result) => result !== null).every((result) => result!.data.code === "topup_open_limit")).toBe(true);
      expect(await count("SELECT count(*) FROM payment_intents WHERE user_id = $1 AND status = 'open'", [userId])).toBe(3);
    });
  });

  describe("the hourly cap", () => {
    async function seedCreations(userId: string, n: number, spacingMinutes = 1) {
      const f = createWalletFactory(fx.q);
      for (let i = 0; i < n; i += 1) await f.intent({ userId, status: "cancelled", createdAt: minutes(-(n - i) * spacingMinutes), deadlineAt: minutes(-1) });
    }

    it("allows ten creations in a rolling hour whatever became of them and refuses the eleventh with a retry time", async () => {
      const userId = await fx.user();
      await seedCreations(userId, 10);
      const error = await failure(create(userId));
      expect(error).toMatchObject({ statusCode: 429, data: { code: "topup_rate_limited" } });
      // The oldest counted creation was 10 minutes ago: allowed again in 50 minutes.
      expect(error!.data.retryAfter).toBe(50 * 60);
      expect(await count("SELECT count(*) FROM payment_intents WHERE user_id = $1", [userId])).toBe(10);
    });

    it("counts a failed start too, and lifts as the oldest creation leaves the window", async () => {
      const userId = await fx.user();
      await seedCreations(userId, 9);
      failing = new Set([1]);
      expect(await failure(create(userId))).toMatchObject({ data: { code: "payment_start_failed" } });
      expect(await failure(create(userId))).toMatchObject({ statusCode: 429 });
      advance(52); // the creation 9 minutes before T0 is then older than the hour (a creation exactly an hour old still counts)
      await expect(create(userId)).resolves.toBeDefined();
    });

    it("does not count creations older than an hour, or another user's", async () => {
      const f = createWalletFactory(fx.q);
      const [userId, other] = [await fx.user(), await fx.user()];
      for (let i = 0; i < 10; i += 1) await f.intent({ userId, status: "cancelled", createdAt: minutes(-61 - i), deadlineAt: minutes(-30) });
      await seedCreations(other, 10);
      await expect(create(userId)).resolves.toBeDefined();
    });

    it("holds under concurrent creates: from nine prior creations three parallel requests start exactly one", async () => {
      const userId = await fx.user();
      await seedCreations(userId, 9);
      const results = await Promise.all(Array.from({ length: 3 }, () => failure(create(userId))));
      expect(results.filter((result) => result === null)).toHaveLength(1);
      expect(results.filter((result) => result !== null).every((result) => result!.statusCode === 429)).toBe(true);
      expect(await count("SELECT count(*) FROM payment_intents WHERE user_id = $1", [userId])).toBe(10);
    });
  });

  describe("continuing a payment", () => {
    it("creates a new attempt, supersedes the previous one, counts the redirect and extends the deadline by 10 minutes", async () => {
      const userId = await fx.user();
      const { id, redirectUrl: first } = await create(userId);
      advance(5);
      const { redirectUrl } = await proceed(userId, id);
      expect(redirectUrl).not.toBe(first);
      const intent = await intentRow(id);
      expect(intent).toMatchObject({ status: "open", redirect_count: 2 });
      expect(intent.deadline_at).toEqual(minutes(35));
      const [one, two] = await attempts(id);
      expect(one).toMatchObject({ sequence: 1, status: "superseded", is_current: false });
      expect(two).toMatchObject({ sequence: 2, status: "redirected", is_current: true, idempotency_key: `topup:${id}:2` });
      expect(two.authority).not.toBe(one.authority);
      expect(redirectUrl.endsWith(two.authority)).toBe(true);
    });

    it("follows the deadline arithmetic at 0, 1, 2 and 3 redirects and is refused after the third", async () => {
      const userId = await fx.user();
      failing = new Set([1]);
      expect(await failure(create(userId))).toMatchObject({ data: { code: "payment_start_failed" } });
      const [cancelled] = await fx.q("SELECT id, redirect_count, deadline_at FROM payment_intents WHERE user_id = $1", [userId]);
      expect(cancelled.redirect_count).toBe(0);
      expect(cancelled.deadline_at).toEqual(minutes(15)); // 0 redirects: created + 15 minutes
      failing = new Set();

      const { id } = await create(userId);
      expect((await intentRow(id)).deadline_at).toEqual(minutes(25)); // 1
      advance(1);
      await proceed(userId, id);
      expect((await intentRow(id)).deadline_at).toEqual(minutes(35)); // 2
      advance(1);
      await proceed(userId, id);
      const third = await intentRow(id);
      expect(third.redirect_count).toBe(3);
      expect(third.deadline_at).toEqual(minutes(45)); // 3, the most a payment can have
      advance(1);
      expect(await failure(proceed(userId, id))).toMatchObject({ statusCode: 409, data: { code: "topup_redirect_limit" } });
      expect((await intentRow(id)).redirect_count).toBe(3);
      expect(await attempts(id)).toHaveLength(3);
    });

    it("leaves exactly one current attempt through every redirect", async () => {
      const userId = await fx.user();
      const { id } = await create(userId);
      await proceed(userId, id);
      await proceed(userId, id);
      const rows = await attempts(id);
      expect(rows.map((row) => [row.sequence, row.status, row.is_current])).toEqual([[1, "superseded", false], [2, "superseded", false], [3, "redirected", true]]);
    });

    it("is refused for another user's top-up, an order payment and an id that does not exist, changing nothing", async () => {
      const f = createWalletFactory(fx.q);
      const [owner, stranger] = [await fx.user(), await fx.user()];
      const { id } = await create(owner);
      const orderIntent = await f.intent({ userId: owner, kind: "order", deadlineAt: minutes(10) });
      for (const [userId, intentId] of [[stranger, id], [owner, orderIntent], [owner, "0190a000-0000-7000-8000-000000000000"]] as const) {
        expect(await failure(proceed(userId, intentId))).toMatchObject({ statusCode: 404, data: { code: "topup_not_found" } });
      }
      expect((await intentRow(id)).redirect_count).toBe(1);
      expect(await attempts(id)).toHaveLength(1);
    });

    it.each(["settled", "expired", "cancelled"] as const)("is refused for a %s top-up", async (status) => {
      const userId = await fx.user();
      const { id } = await create(userId);
      await fx.q("UPDATE payment_intents SET status = $2 WHERE id = $1", [id, status]);
      expect(await failure(proceed(userId, id))).toMatchObject({ statusCode: 409, data: { code: "topup_not_open" } });
      expect(await attempts(id)).toHaveLength(1);
    });

    it("is refused once the deadline has passed, and allowed one moment before it", async () => {
      const userId = await fx.user();
      const [before, at] = [await create(userId), await create(userId)];
      clock = new Date(minutes(25).getTime() - 1);
      await expect(proceed(userId, before.id)).resolves.toBeDefined();
      clock = minutes(25);
      expect(await failure(proceed(userId, at.id))).toMatchObject({ statusCode: 409, data: { code: "topup_not_open" } });
      expect((await intentRow(at.id)).redirect_count).toBe(1);
    });

    it("holds under concurrent requests: five parallel continues from one redirect use exactly the two that remain", async () => {
      const userId = await fx.user();
      const { id } = await create(userId);
      const results = await Promise.all(Array.from({ length: 5 }, () => failure(proceed(userId, id))));
      expect(results.filter((result) => result === null)).toHaveLength(2);
      expect(results.filter((result) => result !== null).every((result) => result!.data.code === "topup_redirect_limit")).toBe(true);
      expect(await intentRow(id)).toMatchObject({ redirect_count: 3 });
      const rows = await attempts(id);
      expect(rows.map((row) => row.sequence)).toEqual([1, 2, 3]);
      expect(rows.filter((row) => row.is_current)).toHaveLength(1);
      expect(new Set(rows.map((row) => row.authority)).size).toBe(3);
    });
  });

  describe("when the provider cannot start the payment", () => {
    it("on the first attempt: the attempt is failed with a safe code, the intent is cancelled, no redirect is consumed and the shopper is told", async () => {
      const userId = await fx.user();
      failing = new Set([1]);
      const error = await failure(create(userId));
      expect(error).toMatchObject({ statusCode: 502, data: { code: "payment_start_failed" } });
      const [intent] = await fx.q("SELECT * FROM payment_intents WHERE user_id = $1", [userId]);
      expect(intent).toMatchObject({ status: "cancelled", redirect_count: 0 });
      const [attempt] = await attempts(intent.id);
      expect(attempt).toMatchObject({ sequence: 1, status: "failed", is_current: false, authority: null, safe_response_code: "timeout" });
    });

    it("a cancelled first attempt does not count as open, so the shopper can try again by hand", async () => {
      const userId = await fx.user();
      failing = new Set([1, 2, 3]);
      for (let i = 0; i < 3; i += 1) expect(await failure(create(userId))).toMatchObject({ data: { code: "payment_start_failed" } });
      failing = new Set();
      await expect(create(userId)).resolves.toBeDefined();
    });

    it("on a later attempt: the new attempt is failed, the intent stays open with its redirects, the previous attempt is still current", async () => {
      const userId = await fx.user();
      const { id } = await create(userId);
      failing = new Set([2]);
      expect(await failure(proceed(userId, id))).toMatchObject({ statusCode: 502, data: { code: "payment_start_failed" } });
      const intent = await intentRow(id);
      expect(intent).toMatchObject({ status: "open", redirect_count: 1 });
      expect(intent.deadline_at).toEqual(minutes(25));
      const [one, two] = await attempts(id);
      expect(one).toMatchObject({ sequence: 1, status: "redirected", is_current: true });
      expect(two).toMatchObject({ sequence: 2, status: "failed", is_current: false, authority: null, safe_response_code: "timeout" });
    });

    it("keeps all three redirects available after failed tries: the failed attempt is retried in place", async () => {
      const userId = await fx.user();
      const { id } = await create(userId);
      failing = new Set([2, 3]);
      for (let i = 0; i < 2; i += 1) expect(await failure(proceed(userId, id))).toMatchObject({ data: { code: "payment_start_failed" } });
      failing = new Set();
      await proceed(userId, id);
      await proceed(userId, id);
      expect(await failure(proceed(userId, id))).toMatchObject({ data: { code: "topup_redirect_limit" } });
      const rows = await attempts(id);
      expect(rows.map((row) => [row.sequence, row.status, row.is_current])).toEqual([[1, "superseded", false], [2, "superseded", false], [3, "redirected", true]]);
      expect((await intentRow(id)).redirect_count).toBe(3);
    });

    it("treats a provider that throws as not started, and never lets a failure leave a half-made attempt current", async () => {
      const userId = await fx.user();
      const { id } = await create(userId);
      provider = { ...provider, async initiate() { throw new Error("boom"); } };
      expect(await failure(proceed(userId, id))).toMatchObject({ statusCode: 502, data: { code: "payment_start_failed" } });
      const rows = await attempts(id);
      expect(rows.filter((row) => row.is_current).map((row) => row.sequence)).toEqual([1]);
      expect(rows[1]).toMatchObject({ status: "failed", safe_response_code: "provider_error" });
    });
  });

  describe("what is stored", () => {
    it("holds no card data, secret or raw provider payload: only the authority and a safe code on the attempt", async () => {
      const userId = await fx.user();
      const { id } = await create(userId);
      const [attempt] = await attempts(id);
      const text = JSON.stringify({ attempt, intent: await intentRow(id) });
      expect(text).not.toMatch(/card|pan|merchant|secret|password/i);
      expect(attempt.provider_reference).toBeNull();
      expect(attempt.verified_at).toBeNull();
    });
  });

  describe("single-link provider policy", () => {
    it("allows one issued link per top-up, extends deadline once to 25 minutes, and blocks concurrent/repeat starts", async () => {
      const userId = await fx.user();
      const singleState = createMockGatewayState();
      const single = createMockPaymentProvider(singleState, undefined, { maxRedirects: 1 });
      const created = await createTopup({ userId, amountToman: 50_000, locale: "fa" }, { db: fx.db, provider: single, callbackUrl: CALLBACK, now: () => clock });
      expect(created.redirectUrl).toBeTruthy();

      const intent = await intentRow(created.id);
      expect(intent.redirect_count).toBe(1);
      expect(intent.deadline_at).toEqual(minutes(25));

      // Wallet read reports canContinue: false for the single-link top-up
      const read = await getWallet({ db: fx.db, userId, now: () => clock, topupLimits: { minToman: 1_000, maxToman: 100_000_000 }, maxRedirects: () => 1 });
      expect(read.pendingTopups).toMatchObject([{ id: created.id, state: "waiting", canContinue: false }]);

      // Concurrent continue attempts are both refused with topup_redirect_limit; no second link or deadline extension
      const payment = () => ({ provider: single, callbackUrl: CALLBACK, now: () => clock });
      const results = await Promise.allSettled([
        continueTopup({ userId, intentId: created.id }, { db: fx.db, now: () => clock, payment }),
        continueTopup({ userId, intentId: created.id }, { db: fx.db, now: () => clock, payment }),
      ]);
      for (const res of results) {
        expect(res.status).toBe("rejected");
        expect((res as PromiseRejectedResult).reason).toMatchObject({ statusCode: 409, data: { code: "topup_redirect_limit" } });
      }
      expect(singleState.payments.size).toBe(1);
      expect((await intentRow(created.id)).deadline_at).toEqual(minutes(25));
    });
  });
});
