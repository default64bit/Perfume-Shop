// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMockGatewayState, createMockPaymentProvider } from "../../server/payments/mock-provider";
import type { PaymentProvider } from "../../server/payments/types";
import { expireDueIntents } from "../../server/services/payment-expiry.service";
import { handlePaymentCallback } from "../../server/services/payment-callback.service";
import { continueTopup, createTopup, getTopupResult, type TopupDeps } from "../../server/services/topups.service";
import { getWallet } from "../../server/services/wallet.service";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for payment-intent expiry (ADR-0027; wallet spec "Expiry of top-ups").
dbSuite("payment-intent expiry", () => {
  const fx = useCatalogFixtures();
  const CALLBACK = "https://shop.test/api/v1/payments/callback/mock";
  const T0 = new Date("2026-10-23T12:00:00.000Z");
  const minutes = (n: number) => new Date(T0.getTime() + n * 60_000);
  let clock: Date;
  let provider: PaymentProvider;
  let gateway: ReturnType<typeof createMockGatewayState>;

  beforeEach(() => {
    clock = T0;
    gateway = createMockGatewayState();
    provider = createMockPaymentProvider(gateway);
  });
  afterEach(async () => {
    for (const table of ["payment_reconciliation_cases", "wallet_ledger_entries", "payment_attempts", "payment_intents", "wallet_accounts"]) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  const deps = () => ({ db: fx.db, now: () => clock });
  const topupDeps = (): TopupDeps => ({ db: fx.db, provider, callbackUrl: CALLBACK, now: () => clock });
  const run = (scope = {}) => expireDueIntents(deps(), scope);
  const start = async (userId: string, amountToman = 150_000) => {
    const created = await createTopup({ userId, amountToman, locale: "fa" }, topupDeps());
    return { id: created.id, authority: created.redirectUrl.split("/").pop()! };
  };
  const intentRow = async (id: string) => (await fx.q("SELECT * FROM payment_intents WHERE id = $1", [id]))[0];
  const attempts = (id: string) => fx.q("SELECT * FROM payment_attempts WHERE intent_id = $1 ORDER BY sequence", [id]);
  const cases = (id: string) => fx.q("SELECT * FROM payment_reconciliation_cases WHERE payment_intent_id = $1", [id]);
  const allCases = async () => Number((await fx.q("SELECT count(*) FROM payment_reconciliation_cases"))[0].count);
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string } }) => error);

  describe("moving intents to expired", () => {
    it("expires an open top-up at its deadline and not a moment before", async () => {
      const userId = await fx.user();
      const { id } = await start(userId); // deadline: T0 + 25 minutes
      clock = new Date(minutes(25).getTime() - 1);
      expect(await run()).toEqual({ expired: 0, noCallbackCases: 0, unknownCases: 0 });
      expect((await intentRow(id)).status).toBe("open");
      clock = minutes(25);
      expect(await run()).toEqual({ expired: 1, noCallbackCases: 1, unknownCases: 0 });
      expect((await intentRow(id)).status).toBe("expired");
    });

    it("is a no-op when nothing is due: nothing changes and no case appears", async () => {
      const userId = await fx.user();
      const { id } = await start(userId);
      const before = await intentRow(id);
      expect(await run()).toEqual({ expired: 0, noCallbackCases: 0, unknownCases: 0 });
      expect(await intentRow(id)).toEqual(before);
      expect(await allCases()).toBe(0);
      expect(await run()).toEqual({ expired: 0, noCallbackCases: 0, unknownCases: 0 });
    });

    it("is idempotent: a second run expires nothing and opens no second case", async () => {
      const userId = await fx.user();
      const { id } = await start(userId);
      clock = minutes(26);
      expect(await run()).toMatchObject({ expired: 1, noCallbackCases: 1 });
      expect(await run()).toEqual({ expired: 0, noCallbackCases: 0, unknownCases: 0 });
      expect(await cases(id)).toHaveLength(1);
    });

    it("leaves settled, cancelled and already expired payments alone", async () => {
      const f = createWalletFactory(fx.q);
      const userId = await fx.user();
      const due = minutes(-5);
      const ids = {
        settled: await f.intent({ userId, status: "settled", deadlineAt: due }),
        cancelled: await f.intent({ userId, status: "cancelled", deadlineAt: due }),
        expired: await f.intent({ userId, status: "expired", deadlineAt: due }),
        settledOrder: await f.intent({ userId, kind: "order", status: "settled", deadlineAt: due }),
      };
      expect(await run()).toEqual({ expired: 0, noCallbackCases: 0, unknownCases: 0 });
      for (const [name, id] of Object.entries(ids)) expect((await intentRow(id)).status, name).toBe(name === "settledOrder" ? "settled" : name);
    });

    it("works through more than one batch", async () => {
      const userId = await fx.user();
      await fx.q(
        `WITH i AS (
           INSERT INTO payment_intents (kind, user_id, amount_toman, locale, status, deadline_at, redirect_count, created_at)
           SELECT 'wallet_topup', $1, 5000, 'fa', 'open', $2::timestamptz - (g || ' seconds')::interval, 1, $2::timestamptz - interval '1 hour' FROM generate_series(1, 230) g
           RETURNING id
         )
         INSERT INTO payment_attempts (intent_id, provider, sequence, idempotency_key, status, is_current, authority, amount_toman, redirected_at)
         SELECT id, 'mock', 1, 'k-' || id, 'redirected', true, 'MOCK-' || id, 5000, $2 FROM i`,
        [userId, T0],
      );
      expect(await run()).toEqual({ expired: 230, noCallbackCases: 230, unknownCases: 0 });
      expect(Number((await fx.q("SELECT count(*) FROM payment_intents WHERE status = 'open'"))[0].count)).toBe(0);
    });

    it("runs safely in parallel: every due intent expires once and gets one case", async () => {
      const userId = await fx.user();
      const ids: string[] = [];
      for (let i = 0; i < 3; i += 1) ids.push((await start(userId)).id);
      const other = await fx.user();
      for (let i = 0; i < 3; i += 1) ids.push((await start(other)).id);
      clock = minutes(30);
      const summaries = await Promise.all(Array.from({ length: 8 }, () => run()));
      expect(summaries.reduce((sum, s) => sum + s.expired, 0)).toBe(6);
      expect(summaries.reduce((sum, s) => sum + s.noCallbackCases, 0)).toBe(6);
      for (const id of ids) {
        expect((await intentRow(id)).status).toBe("expired");
        expect(await cases(id)).toHaveLength(1);
      }
      // Whatever a run skipped because another held it is picked up by the next one: nothing is left behind.
      expect(await run()).toEqual({ expired: 0, noCallbackCases: 0, unknownCases: 0 });
    });
  });

  describe("the cases it opens", () => {
    it("opens no_callback for a redirected top-up with no processable callback, on its current attempt", async () => {
      const userId = await fx.user();
      const { id } = await start(userId, 80_000);
      await continueTopup({ userId, intentId: id }, { ...topupDeps(), payment: topupDeps }); // attempt 2 is current; attempt 1 is superseded
      clock = minutes(60);
      expect(await run()).toEqual({ expired: 1, noCallbackCases: 1, unknownCases: 0 });
      const [one, two] = await attempts(id);
      const found = await cases(id);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ reason: "no_callback", status: "open", payment_attempt_id: two.id, intent_kind: "wallet_topup", expected_amount_toman: "80000" });
      expect(found[0].payment_attempt_id).not.toBe(one.id);
      expect(found[0].resolution).toBeNull();
    });

    it("opens unknown for an attempt whose verification started without a recorded outcome, once the grace period has passed", async () => {
      const userId = await fx.user();
      const { id } = await start(userId);
      await fx.q("UPDATE payment_attempts SET callback_received_at = $2, verification_started_at = $2 WHERE intent_id = $1", [id, minutes(10)]);
      clock = minutes(60);
      expect(await run()).toEqual({ expired: 1, noCallbackCases: 0, unknownCases: 1 });
      expect((await cases(id))[0]).toMatchObject({ reason: "unknown", status: "open" });
      expect((await attempts(id))[0]).toMatchObject({ status: "redirected" }); // the attempt itself is untouched
    });

    it("does not expire an intent while its single verification is still in flight, then does", async () => {
      const userId = await fx.user();
      const { id } = await start(userId);
      await fx.q("UPDATE payment_attempts SET callback_received_at = $2, verification_started_at = $2 WHERE intent_id = $1", [id, minutes(24)]);
      clock = minutes(25.5); // past the deadline, 90 seconds after the verification was taken
      expect(await run()).toEqual({ expired: 0, noCallbackCases: 0, unknownCases: 0 });
      expect((await intentRow(id)).status).toBe("open");
      clock = new Date(minutes(24).getTime() + 120_000); // exactly the grace period later
      expect(await run()).toEqual({ expired: 1, noCallbackCases: 0, unknownCases: 1 });
    });

    it.each([
      ["failed by a NOK", { status: "failed", callback: true }],
      ["failed by a verification", { status: "failed", callback: true, verification: true }],
      ["already unknown", { status: "unknown", callback: true, verification: true }],
      ["succeeded late", { status: "succeeded", callback: true, verification: true }],
    ] as const)("opens no case for an attempt that is %s", async (_name, shape) => {
      const userId = await fx.user();
      const { id } = await start(userId);
      await fx.q(
        "UPDATE payment_attempts SET status = $2, callback_received_at = $3, verification_started_at = $4, provider_reference = $5, verified_at = $6 WHERE intent_id = $1",
        [id, shape.status, minutes(5), "verification" in shape ? minutes(5) : null, shape.status === "succeeded" ? "REF" : null, shape.status === "succeeded" ? minutes(5) : null],
      );
      clock = minutes(60);
      expect(await run()).toEqual({ expired: 1, noCallbackCases: 0, unknownCases: 0 });
      expect(await cases(id)).toEqual([]);
      expect((await intentRow(id)).status).toBe("expired");
    });

    it("leaves a case the attempt already has exactly as it is", async () => {
      const userId = await fx.user();
      const { id } = await start(userId);
      const [attempt] = await attempts(id);
      await fx.q("UPDATE payment_attempts SET status = 'unknown', callback_received_at = $2, verification_started_at = $2 WHERE id = $1", [attempt.id, minutes(5)]);
      await fx.q("INSERT INTO payment_reconciliation_cases (payment_intent_id, payment_attempt_id, intent_kind, expected_amount_toman, reason) VALUES ($1,$2,'wallet_topup',150000,'amount_mismatch')", [id, attempt.id]);
      clock = minutes(60);
      await run();
      const found = await cases(id);
      expect(found).toHaveLength(1);
      expect(found[0].reason).toBe("amount_mismatch");
    });

    it("opens no case for an intent that was never redirected (no authority was issued)", async () => {
      const f = createWalletFactory(fx.q);
      const userId = await fx.user();
      const id = await f.intent({ userId, deadlineAt: minutes(-1), redirectCount: 0 });
      await fx.q("INSERT INTO payment_attempts (intent_id, provider, sequence, idempotency_key, status, is_current, amount_toman) VALUES ($1,'mock',1,'never-redirected','created',true,100000)", [id]);
      expect(await run()).toEqual({ expired: 1, noCallbackCases: 0, unknownCases: 0 });
      expect(await cases(id)).toEqual([]);
    });
  });

  describe("scope", () => {
    it("a user's scope expires only that user's due top-ups", async () => {
      const [one, two] = [await fx.user(), await fx.user()];
      const a = await start(one);
      const b = await start(two);
      clock = minutes(60);
      expect(await run({ userId: one })).toMatchObject({ expired: 1 });
      expect((await intentRow(a.id)).status).toBe("expired");
      expect((await intentRow(b.id)).status).toBe("open");
    });

    it("an intent's scope expires only that intent", async () => {
      const userId = await fx.user();
      const a = await start(userId);
      const b = await start(userId);
      clock = minutes(60);
      expect(await run({ intentId: b.id })).toMatchObject({ expired: 1 });
      expect((await intentRow(a.id)).status).toBe("open");
      expect((await intentRow(b.id)).status).toBe("expired");
    });
  });

  describe("lazy call sites", () => {
    it("the wallet read expires the user's due top-up first, so it is no longer shown as pending", async () => {
      const userId = await fx.user();
      const { id } = await start(userId);
      const read = () => getWallet({ db: fx.db, userId, now: () => clock, topupLimits: { minToman: 1000, maxToman: 100_000_000 } });
      expect((await read()).pendingTopups.map((p) => p.id)).toEqual([id]);
      clock = minutes(26);
      expect((await read()).pendingTopups).toEqual([]);
      expect((await intentRow(id)).status).toBe("expired");
      expect((await cases(id))[0]).toMatchObject({ reason: "no_callback" });
    });

    it("the result endpoint expires a due top-up before reading it", async () => {
      const userId = await fx.user();
      const { id } = await start(userId);
      clock = minutes(26);
      expect((await getTopupResult({ userId, intentId: id }, topupDeps())).outcome).toBe("not_completed");
      expect((await intentRow(id)).status).toBe("expired");
      expect(await cases(id)).toHaveLength(1);
    });

    it("continue payment expires a due top-up and then refuses it", async () => {
      const userId = await fx.user();
      const { id } = await start(userId);
      clock = minutes(26);
      expect(await failure(continueTopup({ userId, intentId: id }, { ...topupDeps(), payment: topupDeps }))).toMatchObject({ statusCode: 409, data: { code: "topup_not_open" } });
      expect((await intentRow(id)).status).toBe("expired");
      expect(await cases(id)).toHaveLength(1);
      expect(await attempts(id)).toHaveLength(1);
    });

    it("a late callback is still verified once, then the intent expires: a success is one late_success case, a NOK none", async () => {
      const userId = await fx.user();
      const paid = await start(userId);
      const refused = await start(userId);
      clock = minutes(30);
      const callbackDeps = { db: fx.db, provider, now: () => clock };
      await handlePaymentCallback({ Authority: paid.authority, Status: "OK" }, callbackDeps);
      await handlePaymentCallback({ Authority: refused.authority, Status: "NOK" }, callbackDeps);
      expect((await intentRow(paid.id)).status).toBe("expired");
      expect(await cases(paid.id)).toMatchObject([{ reason: "late_success" }]);
      expect((await intentRow(refused.id)).status).toBe("expired");
      expect(await cases(refused.id)).toEqual([]);
      expect(Number((await fx.q("SELECT count(*) FROM wallet_ledger_entries"))[0].count)).toBe(0);
    });

    it("a tick that expired the intent first leaves a late callback to upgrade its case to late_success", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      clock = minutes(30);
      await run();
      expect(await cases(id)).toMatchObject([{ reason: "no_callback" }]);
      await handlePaymentCallback({ Authority: authority, Status: "OK" }, { db: fx.db, provider, now: () => clock });
      expect(await cases(id)).toMatchObject([{ reason: "late_success", status: "open" }]);
    });
  });
});
