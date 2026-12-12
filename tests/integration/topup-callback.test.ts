// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMockGatewayState, createMockPaymentProvider, type MockScenario } from "../../server/payments/mock-provider";
import { createZibalProvider } from "../../server/payments/zibal-provider";
import type { PaymentProvider, PaymentResult, VerifyRequest } from "../../server/payments/types";
import { createZibalFake } from "../payments/zibal-fake";
import { handleGatewayReturn, handlePaymentCallback, type TopupCallbackDeps } from "../../server/services/payment-callback.service";
import { continueTopup, createTopup, getTopupResult, type TopupDeps } from "../../server/services/topups.service";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the top-up callback, verification and settlement (wallet spec "The
// top-up lifecycle"; payments spec "Zarinpal uses hosted redirect, callback, then server
// verification" and "Provider callbacks and settlement are idempotent"), driven through the mock
// adapter's scripted endings.
dbSuite("top-up callback and settlement", () => {
  const fx = useCatalogFixtures();
  const CALLBACK = "https://shop.test/api/v1/payments/callback/mock";
  const T0 = new Date("2026-10-23T12:00:00.000Z");
  let clock: Date;
  let gateway: ReturnType<typeof createMockGatewayState>;
  let verifyCalls: VerifyRequest[];
  let verifyDelayMs: number;
  let tamper: ((result: PaymentResult) => PaymentResult) | null;
  let provider: PaymentProvider;
  let settlementErrors: unknown[];

  beforeEach(() => {
    clock = T0;
    verifyCalls = [];
    verifyDelayMs = 0;
    tamper = null;
    settlementErrors = [];
    gateway = createMockGatewayState();
    const inner = createMockPaymentProvider(gateway);
    provider = {
      ...inner,
      async verify(request) {
        verifyCalls.push(request);
        if (verifyDelayMs) await new Promise((resolve) => setTimeout(resolve, verifyDelayMs));
        const result = await inner.verify(request);
        return tamper ? tamper(result) : result;
      },
    };
  });
  afterEach(async () => {
    for (const table of ["payment_reconciliation_cases", "wallet_ledger_entries", "payment_attempts", "payment_intents", "wallet_holds", "wallet_accounts"]) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  const topupDeps = (): TopupDeps => ({ db: fx.db, provider, callbackUrl: CALLBACK, now: () => clock });
  const callbackDeps = (): TopupCallbackDeps => ({ db: fx.db, provider, now: () => clock, onSettlementError: (error) => settlementErrors.push(error) });
  const authorityOf = (redirectUrl: string) => redirectUrl.split("/").pop()!;

  /** A started top-up: its id and the authority of its first attempt. */
  async function start(userId: string, amountToman = 150_000, locale: "fa" | "en" = "fa") {
    const created = await createTopup({ userId, amountToman, locale }, topupDeps());
    return { id: created.id, authority: authorityOf(created.redirectUrl) };
  }
  const returnFromGateway = (authority: string, status: string | null = "OK", extra: Record<string, unknown> = {}) =>
    handlePaymentCallback({ Authority: authority, ...(status === null ? {} : { Status: status }), ...extra }, callbackDeps());
  const script = (authority: string, scenario: MockScenario) => expect(gateway.script(authority, scenario)).toBe(true);

  const intentRow = async (id: string) => (await fx.q("SELECT * FROM payment_intents WHERE id = $1", [id]))[0];
  const attempts = (intentId: string) => fx.q("SELECT * FROM payment_attempts WHERE intent_id = $1 ORDER BY sequence", [intentId]);
  const cases = (intentId: string) => fx.q("SELECT * FROM payment_reconciliation_cases WHERE payment_intent_id = $1 ORDER BY opened_at", [intentId]);
  const ledger = (userId: string) =>
    fx.q("SELECT l.* FROM wallet_ledger_entries l JOIN wallet_accounts w ON w.id = l.wallet_account_id WHERE w.user_id = $1 ORDER BY l.created_at", [userId]);
  const wallet = async (userId: string) => (await fx.q("SELECT * FROM wallet_accounts WHERE user_id = $1", [userId]))[0];
  const totalLedgerEntries = async () => Number((await fx.q("SELECT count(*) FROM wallet_ledger_entries"))[0].count);
  const result = (userId: string, intentId: string) => getTopupResult({ userId, intentId }, { db: fx.db, now: () => clock });
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string } }) => error);

  it("continues and credits the correct top-up across a switch and rollback with colliding authorities", async () => {
    const userId = await fx.user();
    const inner = createMockPaymentProvider(createMockGatewayState(), () => "switch");
    const other = createMockPaymentProvider(createMockGatewayState(), () => "switch");
    const second: PaymentProvider = {
      ...other,
      name: "second",
      async initiate(request) { return { ...await other.initiate(request), provider: "second" }; },
      async verify(request) { return { ...await other.verify(request), provider: "second" }; },
    };
    provider = inner;
    let active: PaymentProvider = provider;
    const payment = (name?: string) => {
      const selected = name === "mock" ? provider : name === "second" ? second : active;
      return { provider: selected, callbackUrl: `https://shop.test/api/v1/payments/callback/${selected.name}`, now: () => clock };
    };
    const create = (amountToman: number) => createTopup({ userId, amountToman, locale: "en" }, { db: fx.db, ...payment() });
    const first = await create(150_000);
    active = second;
    const next = await create(200_000);
    expect(authorityOf(first.redirectUrl)).toBe(authorityOf(next.redirectUrl));

    const continueWith = (id: string) => continueTopup({ userId, intentId: id }, { db: fx.db, now: () => clock, payment });
    const firstContinuation = await continueWith(first.id);
    active = provider;
    const secondContinuation = await continueWith(next.id);
    expect(authorityOf(firstContinuation.redirectUrl)).toBe(authorityOf(secondContinuation.redirectUrl));

    const deliver = (name: string, url: string) => handleGatewayReturn(name, { Authority: authorityOf(url), Status: "OK" }, {
      db: fx.db, now: () => clock, resolveProvider: (gatewayName) => payment(gatewayName).provider,
    });
    const results = await Promise.all([
      deliver("second", secondContinuation.redirectUrl),
      deliver("mock", firstContinuation.redirectUrl),
      deliver("second", secondContinuation.redirectUrl),
    ]);
    expect(results.map(({ location }) => location)).toEqual([
      `/en/profile/wallet?topup=${next.id}`, `/en/profile/wallet?topup=${first.id}`, `/en/profile/wallet?topup=${next.id}`,
    ]);
    expect(await result(userId, first.id)).toMatchObject({ outcome: "succeeded" });
    expect(await result(userId, next.id)).toMatchObject({ outcome: "succeeded" });
    expect(await totalLedgerEntries()).toBe(2);
    expect(Number((await wallet(userId)).posted_balance_toman)).toBe(350_000);
  });

  it("blocks continuation and reviews a matched receipt when the original credentials are missing", async () => {
    const userId = await fx.user();
    const { id, authority } = await start(userId, 150_000, "en");
    const payment = () => { throw new Error("Unavailable"); };
    const continueWith = (owner: string) => continueTopup({ userId: owner, intentId: id }, { db: fx.db, now: () => clock, payment });
    await expect(continueWith(await fx.user())).rejects.toMatchObject({ statusCode: 404 });
    await expect(continueWith(userId)).rejects.toMatchObject({ statusCode: 503, data: { code: "payment_unavailable" } });
    const deliver = () => handleGatewayReturn("mock", { Authority: authority, Status: "OK" }, {
      db: fx.db, now: () => clock, resolveProvider: () => ({ name: "mock", parseCallback: provider.parseCallback }),
    });
    for (const reply of await Promise.all([deliver(), deliver()])) expect(reply.location).toBe(`/en/profile/wallet?topup=${id}`);
    expect(await result(userId, id)).toMatchObject({ outcome: "under_review" });
    expect(await cases(id)).toHaveLength(1);
    expect(await attempts(id)).toHaveLength(1);
    expect(await totalLedgerEntries()).toBe(0);
    expect(verifyCalls).toHaveLength(0);
    await expect(start(userId)).resolves.toHaveProperty("authority");
  });

  describe("a verified success", () => {
    it("credits the wallet once in one commit: wallet row, ledger entry, attempt and intent, then redirects to the wallet page", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId, 150_000);
      const { location } = await returnFromGateway(authority);
      expect(location).toBe(`/profile/wallet?topup=${id}`);
      expect(verifyCalls).toEqual([{ intentId: id, attemptId: (await attempts(id))[0].id, authority, amountToman: 150_000 }]);

      expect(await wallet(userId)).toMatchObject({ posted_balance_toman: "150000", held_total_toman: "0" });
      const entries = await ledger(userId);
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({ type: "topup_credit", amount_toman: "150000", balance_after_toman: "150000", payment_intent_id: id, order_id: null, idempotency_key: `topup:${id}` });
      const [attempt] = await attempts(id);
      expect(attempt).toMatchObject({ status: "succeeded", provider_reference: `MOCK-REF-${authority}`, safe_response_code: "verified", is_current: true });
      expect(attempt.callback_received_at).toEqual(T0);
      expect(attempt.verification_started_at).toEqual(T0);
      expect(attempt.verified_at).toEqual(T0);
      expect(await intentRow(id)).toMatchObject({ status: "settled" });
      expect(await cases(id)).toEqual([]);
    });

    it("uses the English wallet page for an English top-up", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId, 5_000, "en");
      expect((await returnFromGateway(authority)).location).toBe(`/en/profile/wallet?topup=${id}`);
    });

    it("adds to an existing wallet and keeps the counters equal to the ledger", async () => {
      const f = createWalletFactory(fx.q);
      const userId = await fx.user();
      const accountId = await f.account({ userId });
      await f.post({ accountId, type: "adjustment", amountToman: 40_000 });
      await fx.q("UPDATE wallet_accounts SET held_total_toman = 10000 WHERE id = $1", [accountId]);
      const { id, authority } = await start(userId, 60_000);
      await returnFromGateway(authority);
      expect(await wallet(userId)).toMatchObject({ posted_balance_toman: "100000", held_total_toman: "10000" });
      const credit = (await ledger(userId)).find((entry) => entry.type === "topup_credit")!;
      expect(credit).toMatchObject({ amount_toman: "60000", balance_after_toman: "100000", payment_intent_id: id });
      const sum = (await fx.q("SELECT sum(amount_toman) AS s FROM wallet_ledger_entries WHERE wallet_account_id = $1", [accountId]))[0].s;
      expect(Number(sum)).toBe(100_000);
    });

    it("settles at the last moment before the deadline and credits", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      clock = new Date(T0.getTime() + 25 * 60_000 - 1);
      await returnFromGateway(authority);
      expect((await intentRow(id)).status).toBe("settled");
      expect(await cases(id)).toEqual([]);
    });

    it("credits only the intent's own amount, whatever the browser claims", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId, 20_000);
      await returnFromGateway(authority, "OK", { Amount: "99999999", amountToman: "99999999", intentId: "x", userId: "y", Status2: "OK" });
      expect(await wallet(userId)).toMatchObject({ posted_balance_toman: "20000" });
      expect(verifyCalls[0]!.amountToman).toBe(20_000);
      expect((await intentRow(id)).amount_toman).toBe("20000");
    });
  });

  describe("correlation", () => {
    it.each([
      ["an authority nobody was issued", "MOCK-999999-nothing", "OK"],
      ["a malformed authority", "../../etc/passwd", "OK"],
      ["an empty authority", "", "OK"],
    ])("ignores %s: no verification, no change, back to the wallet page", async (_name, authority, status) => {
      const userId = await fx.user();
      await start(userId);
      const { location } = await returnFromGateway(authority, status);
      expect(location).toBe("/profile/wallet");
      expect(verifyCalls).toHaveLength(0);
      expect(await totalLedgerEntries()).toBe(0);
    });

    it("ignores a return with no authority at all", async () => {
      expect((await handlePaymentCallback({ Status: "OK" }, callbackDeps())).location).toBe("/profile/wallet");
      expect((await handlePaymentCallback({}, callbackDeps())).location).toBe("/profile/wallet");
      expect(verifyCalls).toHaveLength(0);
    });

    it("does not verify or record anything when the status is neither OK nor NOK", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      for (const status of [null, "", "ok", "Pending", "1"]) expect((await returnFromGateway(authority, status)).location).toBe(`/profile/wallet?topup=${id}`);
      expect(verifyCalls).toHaveLength(0);
      const [attempt] = await attempts(id);
      expect(attempt).toMatchObject({ status: "redirected", callback_received_at: null, verification_started_at: null });
      // The real return still works afterwards.
      await returnFromGateway(authority);
      expect((await intentRow(id)).status).toBe("settled");
    });

    it("sends an order's payment to its own result page, never to the wallet page (its settlement has its own suite)", async () => {
      const f = createWalletFactory(fx.q);
      const userId = await fx.user();
      const intentId = await f.intent({ userId, kind: "order", deadlineAt: new Date(T0.getTime() + 600_000) });
      const orderId = (await fx.q("SELECT order_id FROM payment_intents WHERE id = $1", [intentId]))[0].order_id as string;
      await fx.q("INSERT INTO payment_attempts (intent_id, provider, sequence, idempotency_key, status, is_current, authority, amount_toman) VALUES ($1,'mock',1,'order-attempt','redirected',true,'MOCK-000777-order',100000)", [intentId]);
      const { location } = await returnFromGateway("MOCK-000777-order", "NOK");
      expect(location).toBe(`/checkout/result/${orderId}`);
      expect(verifyCalls).toHaveLength(0);
    });
  });

  describe("duplicate and parallel callbacks", () => {
    it("a repeated callback or refresh verifies nothing and credits nothing more, and lands on the same page", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      const first = await returnFromGateway(authority);
      for (let i = 0; i < 3; i += 1) expect(await returnFromGateway(authority)).toEqual(first);
      expect(verifyCalls).toHaveLength(1);
      expect(await ledger(userId)).toHaveLength(1);
      expect(await wallet(userId)).toMatchObject({ posted_balance_toman: "150000" });
      expect(await cases(id)).toEqual([]);
    });

    it("eight parallel deliveries make exactly one verification and one credit, and all land on the same page", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      verifyDelayMs = 60; // the other deliveries arrive while the first is still verifying
      const results = await Promise.all(Array.from({ length: 8 }, () => returnFromGateway(authority)));
      expect(new Set(results.map((r) => r.location))).toEqual(new Set([`/profile/wallet?topup=${id}`]));
      expect(verifyCalls).toHaveLength(1);
      expect(await ledger(userId)).toHaveLength(1);
      expect(await wallet(userId)).toMatchObject({ posted_balance_toman: "150000" });
      expect((await intentRow(id)).status).toBe("settled");
      expect(await cases(id)).toEqual([]);
    });

    it("parallel settlements of a user's different top-ups each credit exactly once, with a fresh wallet created once", async () => {
      const userId = await fx.user();
      const [one, two, three] = [await start(userId, 10_000), await start(userId, 20_000), await start(userId, 30_000)];
      await Promise.all([one, two, three].map((t) => returnFromGateway(t.authority)));
      expect(await wallet(userId)).toMatchObject({ posted_balance_toman: "60000" });
      const entries = await ledger(userId);
      expect(entries.map((entry) => Number(entry.amount_toman)).sort((a, b) => a - b)).toEqual([10_000, 20_000, 30_000]);
      expect(Math.max(...entries.map((entry) => Number(entry.balance_after_toman)))).toBe(60_000);
      expect(Number((await fx.q("SELECT count(*) FROM wallet_accounts WHERE user_id = $1", [userId]))[0].count)).toBe(1);
    });

    it("a second delivery after an unknown outcome opens no second case and verifies nothing", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      script(authority, "unknown");
      await returnFromGateway(authority);
      await returnFromGateway(authority);
      expect(verifyCalls).toHaveLength(1);
      expect(await cases(id)).toHaveLength(1);
    });
  });

  describe("failures reported or verified", () => {
    it("NOK fails the attempt without verifying; the top-up stays open and can continue", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      expect((await returnFromGateway(authority, "NOK")).location).toBe(`/profile/wallet?topup=${id}`);
      expect(verifyCalls).toHaveLength(0);
      const [attempt] = await attempts(id);
      expect(attempt).toMatchObject({ status: "failed", safe_response_code: "provider_failed", verification_started_at: null, verified_at: null, provider_reference: null });
      expect(attempt.callback_received_at).toEqual(T0);
      expect(await intentRow(id)).toMatchObject({ status: "open", redirect_count: 1 });
      expect(await totalLedgerEntries()).toBe(0);
      expect(await cases(id)).toEqual([]);
      expect((await result(userId, id)).outcome).toBe("not_completed");

      const next = await continueTopup({ userId, intentId: id }, { ...topupDeps(), payment: topupDeps });
      const rows = await attempts(id);
      expect(rows.map((row) => [row.sequence, row.status, row.is_current])).toEqual([[1, "failed", false], [2, "redirected", true]]);
      expect(next.redirectUrl.endsWith(rows[1].authority)).toBe(true);
    });

    it("a later OK on a NOK authority is handled like a superseded one: never verified, a superseded_success case, no credit", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      await returnFromGateway(authority, "NOK");
      await returnFromGateway(authority, "OK");
      await returnFromGateway(authority, "OK");
      expect(verifyCalls).toHaveLength(0);
      expect(await totalLedgerEntries()).toBe(0);
      const found = await cases(id);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ reason: "superseded_success", status: "open", intent_kind: "wallet_topup", expected_amount_toman: "150000" });
      expect((await intentRow(id)).status).toBe("open");
    });

    it("a definitive verification failure fails the attempt: no credit, no case, the intent stays open", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      script(authority, "failed");
      await returnFromGateway(authority);
      expect(verifyCalls).toHaveLength(1);
      const [attempt] = await attempts(id);
      expect(attempt).toMatchObject({ status: "failed", safe_response_code: "provider_failed", provider_reference: null, verified_at: null });
      expect(attempt.verification_started_at).toEqual(T0);
      expect(await intentRow(id)).toMatchObject({ status: "open" });
      expect(await cases(id)).toEqual([]);
      expect(await totalLedgerEntries()).toBe(0);
      expect((await result(userId, id)).outcome).toBe("not_completed");
      // The same failed attempt, delivered again, neither verifies nor becomes a stale success.
      await returnFromGateway(authority);
      expect(verifyCalls).toHaveLength(1);
      expect(await cases(id)).toEqual([]);
      // The shopper can start again with a remaining redirect.
      await expect(continueTopup({ userId, intentId: id }, { ...topupDeps(), payment: topupDeps })).resolves.toBeDefined();
    });
  });

  describe("outcomes that need a person", () => {
    it.each([
      ["unknown", "unknown", "unreadable_response"],
      ["timeout", "unknown", "timeout"],
      ["already_verified", "unknown", "already_verified"],
      ["amount_mismatch", "amount_mismatch", "amount_mismatch"],
    ] as const)("%s opens a %s case, credits nothing and is never retried", async (scenario, reason, code) => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      script(authority, scenario);
      expect((await returnFromGateway(authority)).location).toBe(`/profile/wallet?topup=${id}`);
      expect(verifyCalls).toHaveLength(1);
      const [attempt] = await attempts(id);
      expect(attempt).toMatchObject({ status: "unknown", safe_response_code: code, provider_reference: null, verified_at: null });
      const found = await cases(id);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ reason, status: "open", expected_amount_toman: "150000" });
      expect(await intentRow(id)).toMatchObject({ status: "open" });
      expect(await totalLedgerEntries()).toBe(0);
      expect(await fx.q("SELECT 1 FROM wallet_accounts")).toEqual([]);
      expect((await result(userId, id)).outcome).toBe("under_review");
      await returnFromGateway(authority);
      expect(verifyCalls).toHaveLength(1);
    });

    it("refuses a new redirect while the payment is unknown, so it cannot be paid twice", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      script(authority, "unknown");
      await returnFromGateway(authority);
      expect(await failure(continueTopup({ userId, intentId: id }, { ...topupDeps(), payment: topupDeps }))).toMatchObject({ statusCode: 409, data: { code: "topup_not_open" } });
      expect(await attempts(id)).toHaveLength(1);
    });

    it("treats an adapter that throws as an unknown answer", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      provider = { ...provider, async verify() { throw new Error("boom"); } };
      await returnFromGateway(authority);
      expect((await attempts(id))[0]).toMatchObject({ status: "unknown", safe_response_code: "provider_error" });
      expect((await cases(id))[0]).toMatchObject({ reason: "unknown" });
      expect(await totalLedgerEntries()).toBe(0);
    });

    it.each([
      ["a different amount", (r: PaymentResult) => ({ ...r, amountToman: 1 }), "amount_mismatch"],
      ["no amount", (r: PaymentResult) => ({ ...r, amountToman: null }), "amount_mismatch"],
      ["no reference", (r: PaymentResult) => ({ ...r, providerReference: null }), "unknown"],
      ["an empty reference", (r: PaymentResult) => ({ ...r, providerReference: "" }), "unknown"],
      ["another intent", (r: PaymentResult) => ({ ...r, intentId: "0190a000-0000-7000-8000-000000000001" }), "unknown"],
      ["another attempt", (r: PaymentResult) => ({ ...r, attemptId: "0190a000-0000-7000-8000-000000000002" }), "unknown"],
      ["another authority", (r: PaymentResult) => ({ ...r, authority: "MOCK-000000-other" }), "unknown"],
    ])("a success claiming %s is not trusted: no credit, an %s case", async (_name, change, reason) => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      tamper = change;
      await returnFromGateway(authority);
      expect(await totalLedgerEntries()).toBe(0);
      expect((await attempts(id))[0]).toMatchObject({ status: "unknown", provider_reference: null, verified_at: null });
      expect((await cases(id))[0]).toMatchObject({ reason });
      expect((await intentRow(id)).status).toBe("open");
    });

    it("a provider reference already used by another payment is a duplicate_success, never a second credit", async () => {
      const f = createWalletFactory(fx.q);
      const userId = await fx.user();
      const other = await f.intent({ userId: await fx.user(), amountToman: 5_000 });
      await fx.q("INSERT INTO payment_attempts (intent_id, provider, sequence, idempotency_key, status, is_current, authority, provider_reference, amount_toman, verified_at) VALUES ($1,'mock',1,'earlier','succeeded',true,'MOCK-000555-earlier','REUSED-REF',5000, now())", [other]);
      const { id, authority } = await start(userId);
      tamper = (r) => ({ ...r, providerReference: "REUSED-REF" });
      await returnFromGateway(authority);
      expect(await totalLedgerEntries()).toBe(0);
      expect((await attempts(id))[0]).toMatchObject({ status: "unknown", provider_reference: null });
      expect((await cases(id))[0]).toMatchObject({ reason: "duplicate_success" });
    });
  });

  describe("stale links", () => {
    it("a callback for a superseded authority is recorded, never verified, and a success on it opens superseded_success", async () => {
      const userId = await fx.user();
      const { id, authority: first } = await start(userId);
      const next = await continueTopup({ userId, intentId: id }, { ...topupDeps(), payment: topupDeps });
      clock = new Date(T0.getTime() + 60_000);
      const { location } = await returnFromGateway(first, "OK");
      expect(location).toBe(`/profile/wallet?topup=${id}`);
      await returnFromGateway(first, "OK");
      expect(verifyCalls).toHaveLength(0);
      const [one, two] = await attempts(id);
      expect(one).toMatchObject({ status: "superseded", is_current: false, verification_started_at: null });
      expect(one.callback_received_at).toEqual(clock);
      expect(two).toMatchObject({ status: "redirected", is_current: true, callback_received_at: null });
      const found = await cases(id);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ reason: "superseded_success", payment_attempt_id: one.id });
      expect(await totalLedgerEntries()).toBe(0);
      expect(await intentRow(id)).toMatchObject({ status: "open" });
      expect((await result(userId, id)).outcome).toBe("replaced");

      // The current authority still settles normally afterwards.
      await returnFromGateway(authorityOf(next.redirectUrl));
      expect(verifyCalls).toHaveLength(1);
      expect(verifyCalls[0]!.attemptId).toBe(two.id);
      expect((await intentRow(id)).status).toBe("settled");
      expect(await wallet(userId)).toMatchObject({ posted_balance_toman: "150000" });
      expect((await result(userId, id)).outcome).toBe("succeeded");
    });

    it("a NOK on a superseded authority is recorded without a case", async () => {
      const userId = await fx.user();
      const { id, authority: first } = await start(userId);
      await continueTopup({ userId, intentId: id }, { ...topupDeps(), payment: topupDeps });
      await returnFromGateway(first, "NOK");
      expect(await cases(id)).toEqual([]);
      expect((await attempts(id))[0]).toMatchObject({ status: "superseded" });
      expect(verifyCalls).toHaveLength(0);
    });

    it("a callback and a continue request racing never leave a verified attempt that was also replaced", async () => {
      const winners = { callback: 0, continuePayment: 0 };
      for (let round = 0; round < 8; round += 1) {
        const userId = await fx.user();
        const { id, authority } = await start(userId);
        verifyDelayMs = 20;
        const [, proceeded] = await Promise.all([returnFromGateway(authority), failure(continueTopup({ userId, intentId: id }, { ...topupDeps(), payment: topupDeps }))]);
        const rows = await attempts(id);
        const first = rows[0];
        if (verifyCalls.some((call) => call.attemptId === first.id)) {
          // The callback won the lock: its verification was taken, so the new redirect was refused.
          winners.callback += 1;
          expect(proceeded, `round ${round}`).toMatchObject({ statusCode: 409 });
          expect(rows).toHaveLength(1);
          expect(first.status).toBe("succeeded");
          expect(Number((await wallet(userId)).posted_balance_toman)).toBe(150_000);
        } else {
          // The continue won: the old link was already replaced when the callback arrived.
          winners.continuePayment += 1;
          expect(proceeded, `round ${round}`).toBeNull();
          expect(first).toMatchObject({ status: "superseded", is_current: false });
          expect(Number((await fx.q("SELECT count(*) FROM wallet_ledger_entries l JOIN wallet_accounts w ON w.id = l.wallet_account_id WHERE w.user_id = $1", [userId]))[0].count)).toBe(0);
          expect((await cases(id))[0]).toMatchObject({ reason: "superseded_success" });
        }
        verifyCalls = [];
      }
      expect(winners.callback + winners.continuePayment).toBe(8);
    });
  });

  describe("late callbacks", () => {
    it("a callback after the deadline is verified once; a success opens late_success with no automatic credit", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      clock = new Date(T0.getTime() + 25 * 60_000); // exactly the deadline
      const { location } = await returnFromGateway(authority);
      expect(location).toBe(`/profile/wallet?topup=${id}`);
      expect(verifyCalls).toHaveLength(1);
      const [attempt] = await attempts(id);
      expect(attempt).toMatchObject({ status: "succeeded", provider_reference: `MOCK-REF-${authority}` });
      expect((await cases(id))[0]).toMatchObject({ reason: "late_success", status: "open" });
      expect(await totalLedgerEntries()).toBe(0);
      expect(await fx.q("SELECT 1 FROM wallet_accounts")).toEqual([]);
      expect((await intentRow(id)).status).not.toBe("settled");
      expect((await result(userId, id)).outcome).toBe("late");
      await returnFromGateway(authority);
      expect(verifyCalls).toHaveLength(1);
      expect(await cases(id)).toHaveLength(1);
    });

    it("is late when the intent already expired, and still verified once", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      clock = new Date(T0.getTime() + 60 * 60_000);
      await fx.q("UPDATE payment_intents SET status = 'expired' WHERE id = $1", [id]);
      await returnFromGateway(authority);
      expect(verifyCalls).toHaveLength(1);
      expect((await cases(id))[0]).toMatchObject({ reason: "late_success" });
      expect((await intentRow(id)).status).toBe("expired");
      expect(await totalLedgerEntries()).toBe(0);
    });

    it("upgrades the no_callback case the expiry service opened, and leaves a resolved case alone", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      const [attempt] = await attempts(id);
      await fx.q("UPDATE payment_intents SET status = 'expired' WHERE id = $1", [id]);
      await fx.q("INSERT INTO payment_reconciliation_cases (payment_intent_id, payment_attempt_id, intent_kind, expected_amount_toman, reason) VALUES ($1,$2,'wallet_topup',150000,'no_callback')", [id, attempt.id]);
      clock = new Date(T0.getTime() + 60 * 60_000);
      await returnFromGateway(authority);
      expect(await cases(id)).toHaveLength(1);
      expect((await cases(id))[0]).toMatchObject({ reason: "late_success", status: "open" });

      const second = await start(userId);
      const [secondAttempt] = await attempts(second.id);
      await fx.q("UPDATE payment_intents SET status = 'expired' WHERE id = $1", [second.id]);
      await fx.q("INSERT INTO payment_reconciliation_cases (payment_intent_id, payment_attempt_id, intent_kind, expected_amount_toman, reason, status, resolution, resolved_by, resolved_at, evidence_reference, resolution_reason) VALUES ($1,$2,'wallet_topup',150000,'no_callback','resolved','no_funds_received',$3,now(),'portal','nothing received')", [second.id, secondAttempt.id, userId]);
      clock = new Date(clock.getTime() + 60_000);
      await returnFromGateway(second.authority);
      expect((await cases(second.id))[0]).toMatchObject({ reason: "no_callback", status: "resolved" });
    });

    it("a failed late verification opens no case; an unknown one opens unknown", async () => {
      const userId = await fx.user();
      const failed = await start(userId);
      const unknown = await start(userId);
      script(failed.authority, "failed");
      script(unknown.authority, "unknown");
      clock = new Date(T0.getTime() + 30 * 60_000);
      await returnFromGateway(failed.authority);
      await returnFromGateway(unknown.authority);
      expect(await cases(failed.id)).toEqual([]);
      expect((await cases(unknown.id))[0]).toMatchObject({ reason: "unknown" });
      expect(await totalLedgerEntries()).toBe(0);
    });

    it("judges lateness by when the callback arrived, not when the slow verification finished", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      clock = new Date(T0.getTime() + 25 * 60_000 - 1000);
      const inner = provider.verify.bind(provider);
      provider = { ...provider, async verify(request) { const answer = await inner(request); clock = new Date(T0.getTime() + 26 * 60_000); return answer; } };
      await returnFromGateway(authority);
      expect((await intentRow(id)).status).toBe("settled");
      expect(await totalLedgerEntries()).toBe(1);
    });
  });

  describe("the crash window and failures while recording", () => {
    /** A database whose second transaction (recording the outcome) fails, like a crash after the verification was taken. */
    const crashAfterClaim = (): TopupCallbackDeps => {
      let transactions = 0;
      const db = new Proxy(fx.db, {
        get(target, property, receiver) {
          if (property === "transaction") {
            return (...args: Parameters<typeof fx.db.transaction>) => {
              transactions += 1;
              if (transactions === 2) return Promise.reject(new Error("connection lost"));
              return target.transaction(...args);
            };
          }
          return Reflect.get(target, property, receiver);
        },
      });
      return { ...callbackDeps(), db: db as typeof fx.db };
    };

    it("leaves the claimed attempt without an outcome, credits nothing, never verifies again and still lands on the wallet page", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      const { location } = await handlePaymentCallback({ Authority: authority, Status: "OK" }, crashAfterClaim());
      expect(location).toBe(`/profile/wallet?topup=${id}`);
      expect(settlementErrors).toHaveLength(1);
      expect(verifyCalls).toHaveLength(1);
      const [attempt] = await attempts(id);
      expect(attempt).toMatchObject({ status: "redirected", verified_at: null, provider_reference: null });
      expect(attempt.verification_started_at).toEqual(T0);
      expect(await totalLedgerEntries()).toBe(0);
      expect((await intentRow(id)).status).toBe("open");

      await returnFromGateway(authority);
      await returnFromGateway(authority);
      expect(verifyCalls).toHaveLength(1);
      expect(await totalLedgerEntries()).toBe(0);
      expect((await result(userId, id)).outcome).toBe("pending");
      expect(await failure(continueTopup({ userId, intentId: id }, { ...topupDeps(), payment: topupDeps }))).toMatchObject({ statusCode: 409 });
    });
  });

  describe("the result endpoint's outcome", () => {
    it("is pending right after the redirect and not_completed once the deadline passed without a callback", async () => {
      const userId = await fx.user();
      const { id } = await start(userId, 70_000);
      expect(await result(userId, id)).toEqual({ id, amountToman: 70_000, outcome: "pending" });
      clock = new Date(T0.getTime() + 25 * 60_000);
      expect((await result(userId, id)).outcome).toBe("not_completed");
    });

    it("is succeeded after a verified success, and not_completed for a cancelled or expired top-up", async () => {
      const userId = await fx.user();
      const paid = await start(userId);
      await returnFromGateway(paid.authority);
      expect((await result(userId, paid.id)).outcome).toBe("succeeded");
      for (const status of ["cancelled", "expired"]) {
        const { id } = await start(userId);
        await fx.q("UPDATE payment_intents SET status = $2 WHERE id = $1", [id, status]);
        expect((await result(userId, id)).outcome).toBe("not_completed");
      }
    });

    it("does not count a resolved case as under review", async () => {
      const userId = await fx.user();
      const { id, authority } = await start(userId);
      script(authority, "unknown");
      await returnFromGateway(authority);
      expect((await result(userId, id)).outcome).toBe("under_review");
      await fx.q("UPDATE payment_reconciliation_cases SET status = 'resolved', resolution = 'no_funds_received', resolved_by = $2, resolved_at = now(), evidence_reference = 'portal', resolution_reason = 'nothing received' WHERE payment_intent_id = $1", [id, userId]);
      expect((await result(userId, id)).outcome).toBe("pending");
    });

    it("answers only the owner: another user's top-up, an order's payment and a missing id are all 404", async () => {
      const f = createWalletFactory(fx.q);
      const [owner, stranger] = [await fx.user(), await fx.user()];
      const { id } = await start(owner);
      const orderIntent = await f.intent({ userId: owner, kind: "order", deadlineAt: new Date(T0.getTime() + 600_000) });
      for (const [userId, intentId] of [[stranger, id], [owner, orderIntent], [owner, "0190a000-0000-7000-8000-000000000000"]] as const) {
        expect(await failure(result(userId, intentId))).toMatchObject({ statusCode: 404, data: { code: "topup_not_found" } });
      }
    });
  });

  describe("no credit without a verified match", () => {
    it.each(["nok", "failed", "unknown", "timeout", "already_verified", "amount_mismatch"] as const)("the %s ending never creates a wallet or a ledger entry", async (scenario) => {
      const userId = await fx.user();
      const { authority } = await start(userId);
      script(authority, scenario);
      await returnFromGateway(authority, scenario === "nok" ? "NOK" : "OK");
      expect(await totalLedgerEntries()).toBe(0);
      expect(await fx.q("SELECT 1 FROM wallet_accounts")).toEqual([]);
    });
  });

  describe("unsigned callback policy (verifyOnFailure + attemptId correlation)", () => {
    it("verifies an unsigned failure signal once, rejects mismatched attemptId, and never triggers a second verify on later signals", async () => {
      const userId = await fx.user();
      const state = createMockGatewayState();
      const base = createMockPaymentProvider(state, undefined, { maxRedirects: 1, verifyOnFailure: true });
      const verified: VerifyRequest[] = [];
      const simZibal: PaymentProvider = {
        ...base,
        name: "zibal",
        parseCallback(query) {
          const authority = typeof query.trackId === "string" ? query.trackId : null;
          const attemptId = typeof query.orderId === "string" ? query.orderId : undefined;
          if (!authority) return null;
          return { authority, reported: query.success === "1" ? "ok" : query.success === "0" ? "nok" : "unknown", attemptId };
        },
        async verify(req) {
          verified.push(req);
          return base.verify(req);
        },
      };

      const created = await createTopup({ userId, amountToman: 75_000, locale: "fa" }, { db: fx.db, provider: simZibal, callbackUrl: "https://shop.test/api/v1/payments/callback/zibal", now: () => clock });
      const authority = authorityOf(created.redirectUrl);
      const [attempt] = await attempts(created.id);

      // Mismatched attemptId is ignored without consuming verification
      await handlePaymentCallback({ trackId: authority, success: "0", orderId: "wrong-attempt-id" }, { db: fx.db, provider: simZibal, now: () => clock });
      expect(verified).toHaveLength(0);

      // Matching unsigned failure signal (success=0) triggers exactly one verification (simulated as success -> credits once)
      state.script(authority, "success");
      await Promise.all([
        handlePaymentCallback({ trackId: authority, success: "0", orderId: attempt!.id }, { db: fx.db, provider: simZibal, now: () => clock }),
        handlePaymentCallback({ trackId: authority, success: "1", orderId: attempt!.id }, { db: fx.db, provider: simZibal, now: () => clock }),
      ]);
      expect(verified).toHaveLength(1);
      expect(await wallet(userId)).toMatchObject({ posted_balance_toman: "75000" });

      // If an early failure verified as failed and a later success signal arrives, open one unknown case without a second verify
      const created2 = await createTopup({ userId, amountToman: 50_000, locale: "fa" }, { db: fx.db, provider: simZibal, callbackUrl: "https://shop.test/api/v1/payments/callback/zibal", now: () => clock });
      const auth2 = authorityOf(created2.redirectUrl);
      const [attempt2] = await attempts(created2.id);
      state.script(auth2, "failed");
      await handlePaymentCallback({ trackId: auth2, success: "0", orderId: attempt2!.id }, { db: fx.db, provider: simZibal, now: () => clock });
      expect(verified).toHaveLength(2);
      await handlePaymentCallback({ trackId: auth2, success: "1", orderId: attempt2!.id }, { db: fx.db, provider: simZibal, now: () => clock });
      expect(verified).toHaveLength(2);
      expect(await cases(created2.id)).toMatchObject([{ reason: "unknown", status: "open" }]);
    });

    it("completes a full Zibal wallet top-up with HTTP fake, including return after switching active gateway", async () => {
      const userId = await fx.user();
      const zibalFake = createZibalFake({ largeIds: true });
      const zibal = createZibalProvider({ merchantId: "zibal-test-merchant", maxAmountToman: 500_000, timeoutMs: 100 }, { fetch: zibalFake.fetch });

      const created = await createTopup({ userId, amountToman: 200_000, locale: "fa" }, { db: fx.db, provider: zibal, callbackUrl: "https://shop.test/api/v1/payments/callback/zibal", now: () => clock });
      expect(created.redirectUrl).toMatch(/^https:\/\/gateway\.zibal\.ir\/start\/9007199254740993001$/);
      const [attempt] = await attempts(created.id);
      const trackId = attempt!.authority as string;

      // Return after switching active gateway back to mock: callback still resolves Zibal and credits once
      const { location } = await handleGatewayReturn("zibal", { trackId, success: "1", orderId: attempt!.id }, {
        db: fx.db,
        now: () => clock,
        resolveProvider: (name) => (name === "zibal" ? zibal : provider),
      });
      expect(location).toBe(`/profile/wallet?topup=${created.id}`);
      expect(await wallet(userId)).toMatchObject({ posted_balance_toman: "200000" });
      expect((await result(userId, created.id)).outcome).toBe("succeeded");
    });
  });
});
