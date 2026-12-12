// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockGatewayState, createMockPaymentProvider, type MockScenario } from "../../server/payments/mock-provider";
import { createZibalProvider } from "../../server/payments/zibal-provider";
import type { InitiateRequest, PaymentProvider, PaymentResult, VerifyRequest } from "../../server/payments/types";
import { createZibalFake } from "../payments/zibal-fake";
import { handlePaymentCallback } from "../../server/services/payment-callback.service";
import { placeOrder } from "../../server/services/checkout-order.service";
import { quoteCheckout } from "../../server/services/checkout-quote.service";
import { getPaymentOutcome } from "../../server/services/order-outcome.service";
import { cancelPendingOrder, continueOrderPayment } from "../../server/services/order-payment.service";
import { expireDueIntents } from "../../server/services/payment-expiry.service";
import type { CheckoutQuoteRequest } from "../../shared/schemas/checkout-quote";
import { createAddressFactory } from "../fixtures/address-factory";
import { createDiscountFactory } from "../fixtures/discount-factory";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Paying an order at the bank and settling it (checkout spec "Order creation", "First bank redirect", "Callback,
// settlement and the result page", "Continue payment and cancel"; payments spec "Order payment flow"; matrix C11 to
// C14), through the mock adapter and real PostgreSQL.
dbSuite("paying an order at the bank", () => {
  const fx = useCatalogFixtures();
  const CALLBACK = "https://shop.test/api/v1/payments/callback/mock";
  // The real clock: orders get their creation time from the database.
  const T0 = new Date();
  let clock: Date;
  let gateway: ReturnType<typeof createMockGatewayState>;
  let provider: PaymentProvider;
  let verifyCalls: VerifyRequest[];
  let verifyDelayMs: number;
  let tamper: ((result: PaymentResult) => PaymentResult) | null;
  let failInitiate: boolean;
  let initiateCalls: InitiateRequest[];
  let settlementErrors: unknown[];
  let providerAvailable: boolean;

  let userId: string;
  let addressId: string;
  let perfumeId: string;
  let tokens = 0;

  const setSettings = (fee: number, threshold: number, giftWrap: number | null) =>
    fx.q("UPDATE shop_settings SET delivery_fee_toman = $1, free_delivery_threshold_toman = $2, gift_wrap_fee_toman = $3, revision = 1 WHERE id = 1", [fee, threshold, giftWrap]);

  beforeEach(async () => {
    clock = T0;
    tokens = 0;
    verifyCalls = [];
    verifyDelayMs = 0;
    tamper = null;
    failInitiate = false;
    initiateCalls = [];
    settlementErrors = [];
    providerAvailable = true;
    gateway = createMockGatewayState();
    const inner = createMockPaymentProvider(gateway);
    provider = {
      ...inner,
      async initiate(request) {
        initiateCalls.push(request);
        if (failInitiate) return { ok: false, provider: "mock", diagnostic: "provider_error" };
        return inner.initiate(request);
      },
      async verify(request) {
        verifyCalls.push(request);
        if (verifyDelayMs) await new Promise((resolve) => setTimeout(resolve, verifyDelayMs));
        const result = await inner.verify(request);
        return tamper ? tamper(result) : result;
      },
    };
    await setSettings(50_000, 2_000_000, 30_000);
    userId = await fx.user();
    await fx.q("UPDATE users SET phone_e164 = '+989121110000' WHERE id = $1", [userId]);
    addressId = (await createAddressFactory(fx.q).address({ userId, isDefault: true })).id;
    const brand = await fx.brand("Brand");
    const sizeId = await fx.size(50, true);
    perfumeId = (await fx.perfume({ brandId: brand, prices: [[sizeId, 400_000]] })).id;
    await fx.q("INSERT INTO permissions (key) VALUES ('manage-order-fulfillment') ON CONFLICT DO NOTHING");
  });

  const SCRATCH = ["payment_reconciliation_cases", "notification_outbox", "notifications", "checkout_quotes", "discount_reservations", "discount_codes", "wallet_ledger_entries", "wallet_holds", "wallet_accounts", "payment_attempts", "payment_intents", "order_state_history", "order_items", "orders", "addresses"];
  afterEach(async () => {
    for (const table of SCRATCH) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  const request = (overrides: Partial<CheckoutQuoteRequest> = {}): CheckoutQuoteRequest => ({
    lines: [{ perfumeId, sizeMl: 50, quantity: 2, lastSeenPriceToman: 400_000 }],
    addressId,
    givenName: "Sara",
    familyName: "Rad",
    telephone: null,
    recipient: null,
    discountCode: null,
    giftWrap: false,
    locale: "en",
    ...overrides,
  });
  const newToken = () => `token-${(tokens += 1)}`;
  const payment = () => {
    if (!providerAvailable) throw new Error("no provider");
    return { provider, callbackUrl: CALLBACK, now: () => clock };
  };
  const fund = (posted: number, forUser = userId, held = 0) => createWalletFactory(fx.q).account({ userId: forUser, postedBalanceToman: posted, heldTotalToman: held });
  const quote = (overrides: Partial<CheckoutQuoteRequest> = {}, as = userId) => quoteCheckout({ db: fx.db, userId: as, now: () => clock, newToken }, request(overrides));
  const place = (token: string, overrides: Partial<CheckoutQuoteRequest> = {}, as = userId) => placeOrder({ db: fx.db, userId: as, now: () => clock, newToken, correlationId: "req-1", payment }, { ...request(overrides), token });
  const quoteAndPlace = async (overrides: Partial<CheckoutQuoteRequest> = {}, as = userId) => (await place((await quote(overrides, as)).token!, overrides, as)).order;
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string; current?: Record<string, unknown> } }) => error);

  const authorityOf = (redirectUrl: string) => redirectUrl.split("/").pop()!;
  const callbackDeps = () => ({ db: fx.db, provider, now: () => clock, onSettlementError: (error: unknown) => settlementErrors.push(error) });
  const returnFromGateway = (authority: string, status: string | null = "OK") => handlePaymentCallback({ Authority: authority, ...(status === null ? {} : { Status: status }) }, callbackDeps());
  const script = (authority: string, scenario: MockScenario) => expect(gateway.script(authority, scenario)).toBe(true);
  /** An order placed and sent to the bank: its id and the authority of redirect #1. */
  async function atTheBank(overrides: Partial<CheckoutQuoteRequest> = {}, as = userId) {
    const order = await quoteAndPlace(overrides, as);
    expect(order.redirectUrl).toBeDefined();
    return { orderId: order.orderId, orderNumber: order.orderNumber, authority: authorityOf(order.redirectUrl!) };
  }

  const orderRow = async (id: string) => (await fx.q("SELECT * FROM orders WHERE id = $1", [id]))[0];
  const intentOf = async (orderId: string) => (await fx.q("SELECT * FROM payment_intents WHERE order_id = $1", [orderId]))[0];
  const attemptsOf = async (orderId: string) => fx.q("SELECT a.* FROM payment_attempts a JOIN payment_intents i ON i.id = a.intent_id WHERE i.order_id = $1 ORDER BY a.sequence", [orderId]);
  const casesOf = async (orderId: string) => fx.q("SELECT c.* FROM payment_reconciliation_cases c JOIN payment_intents i ON i.id = c.payment_intent_id WHERE i.order_id = $1", [orderId]);
  const walletRow = async () => (await fx.q("SELECT * FROM wallet_accounts WHERE user_id = $1", [userId]))[0];
  const debits = (orderId: string) => fx.q("SELECT * FROM wallet_ledger_entries WHERE order_id = $1 AND type = 'order_debit'", [orderId]);
  const outcomeOf = (orderId: string) => getPaymentOutcome({ db: fx.db, userId, orderId, now: () => clock });
  const count = async (table: string, where = "true") => Number((await fx.q(`SELECT count(*) AS n FROM ${table} WHERE ${where}`))[0].n);

  describe("creation (the bank path)", () => {
    it("creates a pending order with its intent (15 minutes), sends redirect #1 and holds nothing when the wallet is empty", async () => {
      const order = await quoteAndPlace();
      expect(order).toMatchObject({ status: "pending_payment", orderNumber: expect.any(Number), redirectUrl: expect.stringContaining("/") });
      expect(order.paymentStartFailed).toBeUndefined();
      expect((await orderRow(order.orderId)).state).toBe("pending_payment");
      expect((await orderRow(order.orderId)).paid_at).toBeNull();
      const intent = await intentOf(order.orderId);
      expect(intent).toMatchObject({ kind: "order", user_id: userId, amount_toman: "850000", locale: "en", status: "open", redirect_count: 1 });
      // Created at the clock, redirect #1 extends it by 10 minutes: created + 15 + 10.
      expect(intent.deadline_at.getTime()).toBe(T0.getTime() + 25 * 60_000);
      const [attempt] = await attemptsOf(order.orderId);
      expect(attempt).toMatchObject({ sequence: 1, status: "redirected", is_current: true, amount_toman: "850000", provider: "mock" });
      expect(attempt.authority).toBe(authorityOf(order.redirectUrl!));
      expect(await count("wallet_holds")).toBe(0);
      expect(await count("wallet_ledger_entries")).toBe(0);
      // Nothing is announced before the order is paid.
      expect(await count("notification_outbox")).toBe(0);
      expect(await count("notifications")).toBe(0);
      const history = await fx.q("SELECT from_state, to_state FROM order_state_history WHERE order_id = $1", [order.orderId]);
      expect(history).toEqual([{ from_state: null, to_state: "pending_payment" }]);
      expect(initiateCalls).toHaveLength(1);
      expect(initiateCalls[0]).toMatchObject({ amountToman: 850_000, callbackUrl: CALLBACK });
    });

    it("holds the wallet contribution (not a debit), asks the bank for the rest only, and excludes held funds from the next order", async () => {
      await fund(300_000);
      const order = await quoteAndPlace();
      const [hold] = await fx.q("SELECT * FROM wallet_holds WHERE order_id = $1", [order.orderId]);
      expect(hold).toMatchObject({ amount_toman: "300000", status: "active", resolved_at: null });
      expect(await walletRow()).toMatchObject({ posted_balance_toman: "300000", held_total_toman: "300000" });
      expect((await intentOf(order.orderId)).amount_toman).toBe("550000");
      expect(initiateCalls[0]!.amountToman).toBe(550_000);
      expect(await count("wallet_ledger_entries")).toBe(0);
      // A second order sees nothing spendable.
      const second = await quote();
      expect(second).toMatchObject({ walletContributionToman: 0, gatewayAmountToman: 850_000 });
    });

    it("lets the wallet give way so exactly 1,000 goes to the bank", async () => {
      await fund(849_500);
      const order = await quoteAndPlace();
      expect((await fx.q("SELECT amount_toman FROM wallet_holds WHERE order_id = $1", [order.orderId]))[0].amount_toman).toBe("849000");
      expect((await intentOf(order.orderId)).amount_toman).toBe("1000");
    });

    it("reserves the discount code (not consumed) and counts it against the cap while the order waits", async () => {
      const { code, id } = await createDiscountFactory(fx.q).discount({ code: "TEN", percentage: 10, maxRedemptions: 1 });
      const order = await quoteAndPlace({ discountCode: code });
      const [reservation] = await fx.q("SELECT * FROM discount_reservations WHERE order_id = $1", [order.orderId]);
      expect(reservation).toMatchObject({ discount_code_id: id, user_id: userId, status: "reserved", resolved_at: null });
      expect((await fx.q("SELECT used_count FROM discount_codes WHERE id = $1", [id]))[0].used_count).toBe(1);
      expect((await orderRow(order.orderId)).discount_toman).toBe("80000");
      // The code is used up for everyone else, and held for this shopper.
      const other = await fx.user();
      await createAddressFactory(fx.q).address({ userId: other, isDefault: true });
      expect((await quote({ discountCode: code })).discountError).toEqual({ code: "discount_already_used" });
    });

    it("two checkouts racing for the same wallet funds: one holds them, the other goes stale on the changed split", async () => {
      await fund(500_000);
      const a = (await quote()).token!;
      const b = (await quote()).token!;
      const results = await Promise.allSettled([place(a), place(b)]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const loser = results.find((r): r is PromiseRejectedResult => r.status === "rejected")!;
      expect(loser.reason).toMatchObject({ statusCode: 409, data: { code: "quote_stale" } });
      expect(await count("wallet_holds")).toBe(1);
      expect(await walletRow()).toMatchObject({ posted_balance_toman: "500000", held_total_toman: "500000" });
    });

    it("answers a replay of a used token with the same pending order and sends no second redirect", async () => {
      const token = (await quote()).token!;
      const first = await place(token);
      const again = await place(token);
      expect(again.replay).toBe(true);
      expect(again.order).toMatchObject({ orderId: first.order.orderId, status: "pending_payment" });
      expect(again.order.redirectUrl).toBeUndefined();
      expect(initiateCalls).toHaveLength(1);
      expect(await count("payment_intents")).toBe(1);
    });
  });

  describe("a provider that cannot start the payment (C11)", () => {
    it("leaves the order pending with nothing charged and no redirect used, reporting paymentStartFailed", async () => {
      await fund(300_000);
      const { code, id } = await createDiscountFactory(fx.q).discount({ code: "TEN" });
      failInitiate = true;
      const order = await quoteAndPlace({ discountCode: code });
      expect(order).toMatchObject({ status: "pending_payment", paymentStartFailed: true });
      expect(order.redirectUrl).toBeUndefined();
      expect((await orderRow(order.orderId)).state).toBe("pending_payment");
      expect(await intentOf(order.orderId)).toMatchObject({ status: "open", redirect_count: 0 });
      const [attempt] = await attemptsOf(order.orderId);
      expect(attempt).toMatchObject({ sequence: 1, status: "failed", is_current: false, authority: null });
      // The hold and the reservation stay while the order is pending.
      expect((await fx.q("SELECT status FROM wallet_holds WHERE order_id = $1", [order.orderId]))[0].status).toBe("active");
      expect((await fx.q("SELECT status FROM discount_reservations WHERE order_id = $1", [order.orderId]))[0].status).toBe("reserved");
      expect((await fx.q("SELECT used_count FROM discount_codes WHERE id = $1", [id]))[0].used_count).toBe(1);
      expect(await count("wallet_ledger_entries")).toBe(0);
      // The result page says so and offers to try again.
      expect(await outcomeOf(order.orderId)).toMatchObject({ outcome: "not_completed", startFailed: true, canContinue: true });
    });

    it("reads a provider that is not configured the same way", async () => {
      providerAvailable = false;
      const order = await quoteAndPlace();
      expect(order).toMatchObject({ status: "pending_payment", paymentStartFailed: true });
      expect((await intentOf(order.orderId)).redirect_count).toBe(0);
    });

    it("Try again starts redirect #1 on the same order, reusing the hold and the intent", async () => {
      await fund(300_000);
      failInitiate = true;
      const order = await quoteAndPlace();
      failInitiate = false;
      const result = await continueOrderPayment({ db: fx.db, userId, orderId: order.orderId, payment, now: () => clock });
      expect(result.redirectUrl).toContain("/");
      expect(await intentOf(order.orderId)).toMatchObject({ redirect_count: 1, status: "open" });
      const attempts = await attemptsOf(order.orderId);
      expect(attempts).toHaveLength(1);
      expect(attempts[0]).toMatchObject({ sequence: 1, status: "redirected", is_current: true });
      expect(await count("wallet_holds")).toBe(1);
      expect(await count("payment_intents")).toBe(1);
      expect(await outcomeOf(order.orderId)).toMatchObject({ outcome: "pending", startFailed: false });
    });
  });

  it("keeps the gateway of a failed first attempt after a switch", async () => {
    failInitiate = true;
    const order = await quoteAndPlace();
    expect(order.paymentStartFailed).toBe(true);
    failInitiate = false;
    const currentGateway = { ...createMockPaymentProvider(createMockGatewayState()), name: "second" };
    const result = await continueOrderPayment({
      db: fx.db, userId, orderId: order.orderId, now: () => clock,
      payment: (name) => ({ ...payment(), provider: name === provider.name ? provider : currentGateway }),
    });
    expect(initiateCalls).toHaveLength(2);
    const authority = result.redirectUrl.split("/").pop()!;
    expect(await handlePaymentCallback({ Authority: authority, Status: "OK" }, { ...callbackDeps(), provider: currentGateway }))
      .toEqual({ location: "/profile/wallet" });
    await Promise.all([returnFromGateway(authority), returnFromGateway(authority)]);
    expect(verifyCalls).toHaveLength(1);
    expect(await outcomeOf(order.orderId)).toMatchObject({ outcome: "paid" });
  });

  describe("continuing a payment", () => {
    it("a second redirect supersedes the first, counts, and extends the deadline by 10 minutes", async () => {
      const order = await atTheBank();
      const result = await continueOrderPayment({ db: fx.db, userId, orderId: order.orderId, payment, now: () => clock });
      const attempts = await attemptsOf(order.orderId);
      expect(attempts.map((a) => [a.sequence, a.status, a.is_current])).toEqual([[1, "superseded", false], [2, "redirected", true]]);
      expect(attempts[1]!.authority).toBe(authorityOf(result.redirectUrl));
      const intent = await intentOf(order.orderId);
      expect(intent.redirect_count).toBe(2);
      expect(intent.deadline_at.getTime()).toBe(T0.getTime() + 35 * 60_000);
    });

    it("refuses a fourth redirect, another shopper's order, a settled order and one past its deadline", async () => {
      const order = await atTheBank();
      await continueOrderPayment({ db: fx.db, userId, orderId: order.orderId, payment, now: () => clock });
      await continueOrderPayment({ db: fx.db, userId, orderId: order.orderId, payment, now: () => clock });
      expect(await failure(continueOrderPayment({ db: fx.db, userId, orderId: order.orderId, payment, now: () => clock }))).toMatchObject({ statusCode: 409, data: { code: "order_redirect_limit" } });
      const stranger = await fx.user();
      expect(await failure(continueOrderPayment({ db: fx.db, userId: stranger, orderId: order.orderId, payment, now: () => clock }))).toMatchObject({ statusCode: 404 });
      clock = new Date(T0.getTime() + 46 * 60_000);
      expect(await failure(continueOrderPayment({ db: fx.db, userId, orderId: order.orderId, payment, now: () => clock }))).toMatchObject({ statusCode: 409 });
    });

    it("keeps the attempt it started failing from consuming a redirect", async () => {
      const order = await atTheBank();
      failInitiate = true;
      expect(await failure(continueOrderPayment({ db: fx.db, userId, orderId: order.orderId, payment, now: () => clock }))).toMatchObject({ statusCode: 502, data: { code: "payment_start_failed" } });
      const intent = await intentOf(order.orderId);
      expect(intent.redirect_count).toBe(1);
      const attempts = await attemptsOf(order.orderId);
      expect(attempts.find((a) => a.sequence === 1)).toMatchObject({ status: "redirected", is_current: true });
    });
  });

  describe("a verified on-time success (C12)", () => {
    it("settles once: hold into one order_debit, reservation consumed, order paid, attempt succeeded, notifications written", async () => {
      await fund(300_000);
      const { code, id } = await createDiscountFactory(fx.q).discount({ code: "TEN", percentage: 10, maxRedemptions: 5 });
      const order = await atTheBank({ discountCode: code });
      script(order.authority, "success");
      clock = new Date(T0.getTime() + 5 * 60_000);
      const redirect = await returnFromGateway(order.authority);
      expect(redirect.location).toBe(`/en/checkout/result/${order.orderId}`);
      expect(verifyCalls).toHaveLength(1);
      expect(verifyCalls[0]).toMatchObject({ authority: order.authority, amountToman: 470_000 });

      const row = await orderRow(order.orderId);
      expect(row.state).toBe("paid");
      expect(row.paid_at.getTime()).toBe(clock.getTime());
      const history = await fx.q("SELECT from_state, to_state, actor_type, actor_user_id FROM order_state_history WHERE order_id = $1 ORDER BY created_at, id", [order.orderId]);
      expect(history).toEqual([
        { from_state: null, to_state: "pending_payment", actor_type: "user", actor_user_id: userId },
        { from_state: "pending_payment", to_state: "paid", actor_type: "system", actor_user_id: null },
      ]);
      // The hold became exactly one debit of the wallet part; the bank part never touched the wallet.
      const [debit] = await debits(order.orderId);
      expect(debit).toMatchObject({ amount_toman: "-300000", balance_after_toman: "0", idempotency_key: `order:${order.orderId}` });
      expect(await debits(order.orderId)).toHaveLength(1);
      expect(await walletRow()).toMatchObject({ posted_balance_toman: "0", held_total_toman: "0" });
      expect((await fx.q("SELECT status, resolved_at FROM wallet_holds WHERE order_id = $1", [order.orderId]))[0]).toMatchObject({ status: "consumed" });
      expect((await fx.q("SELECT status FROM discount_reservations WHERE order_id = $1", [order.orderId]))[0].status).toBe("consumed");
      expect((await fx.q("SELECT used_count FROM discount_codes WHERE id = $1", [id]))[0].used_count).toBe(1);
      const [attempt] = await attemptsOf(order.orderId);
      expect(attempt).toMatchObject({ status: "succeeded", safe_response_code: "verified" });
      expect(attempt.provider_reference).toEqual(expect.any(String));
      expect(attempt.verified_at).toBeInstanceOf(Date);
      expect((await intentOf(order.orderId)).status).toBe("settled");
      expect(await casesOf(order.orderId)).toHaveLength(0);
      // The paid SMS and the admin item, written in the same commit.
      expect((await fx.q("SELECT event_key, locale, recipient, tokens FROM notification_outbox"))).toEqual([{ event_key: "order.paid", locale: "en", recipient: "+989121110000", tokens: [String(order.orderNumber), "770,000"] }]);
      expect((await fx.q("SELECT type, required_permission FROM notifications"))).toEqual([{ type: "order.awaiting_processing", required_permission: "manage-order-fulfillment" }]);
      expect(await outcomeOf(order.orderId)).toMatchObject({ outcome: "paid", payableTotalToman: 770_000, walletToman: 300_000, canContinue: false });
      expect(settlementErrors).toEqual([]);
    });

    it("an order paid only at the bank has no wallet debit and no hold, and still settles", async () => {
      const order = await atTheBank();
      script(order.authority, "success");
      await returnFromGateway(order.authority);
      expect((await orderRow(order.orderId)).state).toBe("paid");
      expect(await count("wallet_ledger_entries")).toBe(0);
      expect(await count("wallet_holds")).toBe(0);
      expect(await outcomeOf(order.orderId)).toMatchObject({ outcome: "paid", walletToman: 0 });
    });

    it("a duplicate callback answers the same place and changes nothing", async () => {
      await fund(300_000);
      const order = await atTheBank();
      script(order.authority, "success");
      const first = await returnFromGateway(order.authority);
      const second = await returnFromGateway(order.authority);
      expect(second).toEqual(first);
      expect(verifyCalls).toHaveLength(1);
      expect(await debits(order.orderId)).toHaveLength(1);
      expect(await count("notification_outbox")).toBe(1);
      expect(await count("notifications")).toBe(1);
      expect(await count("order_state_history", `order_id = '${order.orderId}'`)).toBe(2);
      expect(await walletRow()).toMatchObject({ posted_balance_toman: "0", held_total_toman: "0" });
    });

    it("parallel callbacks (with a slow verification) verify once and settle once", async () => {
      await fund(300_000);
      const order = await atTheBank();
      script(order.authority, "success");
      verifyDelayMs = 80;
      await Promise.all([1, 2, 3, 4, 5].map(() => returnFromGateway(order.authority)));
      expect(verifyCalls).toHaveLength(1);
      expect(await debits(order.orderId)).toHaveLength(1);
      expect(await count("notification_outbox")).toBe(1);
      expect((await orderRow(order.orderId)).state).toBe("paid");
      expect(await walletRow()).toMatchObject({ posted_balance_toman: "0", held_total_toman: "0" });
      expect(settlementErrors).toEqual([]);
    });

    it("a new order created while a callback settles another never double-spends the wallet", async () => {
      await fund(300_000);
      const first = await atTheBank({ lines: [{ perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 400_000 }] });
      script(first.authority, "success");
      verifyDelayMs = 60;
      const secondToken = (await quote()).token!;
      const results = await Promise.allSettled([returnFromGateway(first.authority), place(secondToken)]);
      expect(results.every((r) => r.status === "fulfilled" || (r as PromiseRejectedResult).reason?.data?.code === "quote_stale")).toBe(true);
      const wallet = await walletRow();
      expect(Number(wallet.posted_balance_toman)).toBeGreaterThanOrEqual(Number(wallet.held_total_toman));
      expect((await orderRow(first.orderId)).state).toBe("paid");
      expect(await debits(first.orderId)).toHaveLength(1);
    });
  });

  describe("outcomes that leave the order pending", () => {
    it.each([
      ["amount_mismatch", "amount_mismatch"],
      ["unknown", "unknown"],
      ["already_verified", "unknown"],
      ["timeout", "unknown"],
    ] as const)("%s opens a %s case, leaves the order pending with its hold and reservation, and reads as under review", async (scenario, reason) => {
      await fund(300_000);
      const { code } = await createDiscountFactory(fx.q).discount();
      const order = await atTheBank({ discountCode: code });
      script(order.authority, scenario);
      await returnFromGateway(order.authority);
      expect((await orderRow(order.orderId)).state).toBe("pending_payment");
      expect((await casesOf(order.orderId)).map((c) => c.reason)).toEqual([reason]);
      expect((await attemptsOf(order.orderId))[0]!.status).toBe("unknown");
      expect(await debits(order.orderId)).toHaveLength(0);
      expect(await walletRow()).toMatchObject({ posted_balance_toman: "300000", held_total_toman: "300000" });
      expect((await fx.q("SELECT status FROM discount_reservations WHERE order_id = $1", [order.orderId]))[0].status).toBe("reserved");
      expect(await count("notification_outbox")).toBe(0);
      expect(await outcomeOf(order.orderId)).toMatchObject({ outcome: "under_review", canContinue: false });
    });

    it("a reference another payment already used opens a duplicate_success case and settles nothing", async () => {
      const first = await atTheBank();
      script(first.authority, "success");
      tamper = (result) => ({ ...result, providerReference: "REF-SAME" });
      await returnFromGateway(first.authority);
      const secondOrder = await atTheBank();
      script(secondOrder.authority, "success");
      await returnFromGateway(secondOrder.authority);
      expect((await orderRow(first.orderId)).state).toBe("paid");
      expect((await orderRow(secondOrder.orderId)).state).toBe("pending_payment");
      expect((await casesOf(secondOrder.orderId)).map((c) => c.reason)).toEqual(["duplicate_success"]);
    });

    it("a success that does not match the intent or the amount is never settled", async () => {
      const order = await atTheBank();
      script(order.authority, "success");
      tamper = (result) => ({ ...result, amountToman: 1 });
      await returnFromGateway(order.authority);
      expect((await orderRow(order.orderId)).state).toBe("pending_payment");
      expect((await casesOf(order.orderId)).map((c) => c.reason)).toEqual(["amount_mismatch"]);
    });

    it.each([["failed"], ["nok"]] as const)("a %s payment fails only its attempt: the order stays pending, can try again, and reads as not completed", async (scenario) => {
      await fund(300_000);
      const order = await atTheBank();
      script(order.authority, scenario);
      await returnFromGateway(order.authority, scenario === "nok" ? "NOK" : "OK");
      expect((await orderRow(order.orderId)).state).toBe("pending_payment");
      expect((await attemptsOf(order.orderId))[0]!.status).toBe("failed");
      expect((await fx.q("SELECT status FROM wallet_holds WHERE order_id = $1", [order.orderId]))[0].status).toBe("active");
      expect(await casesOf(order.orderId)).toHaveLength(0);
      expect(await outcomeOf(order.orderId)).toMatchObject({ outcome: "not_completed", canContinue: true, startFailed: false });
      // And it can still be paid on a new redirect.
      const again = await continueOrderPayment({ db: fx.db, userId, orderId: order.orderId, payment, now: () => clock });
      script(authorityOf(again.redirectUrl), "success");
      await returnFromGateway(authorityOf(again.redirectUrl));
      expect((await orderRow(order.orderId)).state).toBe("paid");
      expect(await debits(order.orderId)).toHaveLength(1);
    });

    it("waits as pending after the redirect until the bank returns, and has no polling or provider call", async () => {
      const order = await atTheBank();
      expect(await outcomeOf(order.orderId)).toMatchObject({ outcome: "pending", canContinue: true, deadlineAt: expect.any(String) });
      expect(verifyCalls).toHaveLength(0);
    });
  });

  describe("returns that are never verified", () => {
    it("a callback on a superseded authority is recorded, not verified, and opens superseded_success when it says OK", async () => {
      const order = await atTheBank();
      const second = await continueOrderPayment({ db: fx.db, userId, orderId: order.orderId, payment, now: () => clock });
      script(order.authority, "success");
      await returnFromGateway(order.authority);
      expect(verifyCalls).toHaveLength(0);
      expect((await orderRow(order.orderId)).state).toBe("pending_payment");
      expect((await casesOf(order.orderId)).map((c) => c.reason)).toEqual(["superseded_success"]);
      expect(await outcomeOf(order.orderId)).toMatchObject({ outcome: "replaced" });
      // The current authority still settles.
      script(authorityOf(second.redirectUrl), "success");
      await returnFromGateway(authorityOf(second.redirectUrl));
      expect((await orderRow(order.orderId)).state).toBe("paid");
    });

    it("a callback at or after the deadline is never verified, and an OK opens superseded_success", async () => {
      await fund(300_000);
      const order = await atTheBank();
      script(order.authority, "success");
      clock = new Date(T0.getTime() + 25 * 60_000);
      await returnFromGateway(order.authority);
      expect(verifyCalls).toHaveLength(0);
      // Never settled; the lazy expiry that follows the callback ends the order and frees the funds.
      expect((await orderRow(order.orderId)).state).toBe("expired");
      expect((await casesOf(order.orderId)).map((c) => c.reason)).toEqual(["superseded_success"]);
      expect(await debits(order.orderId)).toHaveLength(0);
      expect(await holdRow(order.orderId)).toMatchObject({ status: "released" });
    });

    it("an unknown authority lands on the wallet page and touches nothing", async () => {
      const order = await atTheBank();
      const redirect = await returnFromGateway("not-an-authority");
      expect(redirect.location).toBe("/profile/wallet");
      expect((await orderRow(order.orderId)).state).toBe("pending_payment");
    });

    it("an order that stopped waiting before the settlement committed is recorded for an admin, never paid", async () => {
      await fund(300_000);
      const order = await atTheBank();
      script(order.authority, "success");
      // A cancellation that won the race (the cancel flow itself is a later slice): the order is terminal.
      await fx.q("ALTER TABLE orders DISABLE TRIGGER ALL");
      await fx.q("UPDATE orders SET state = 'cancelled' WHERE id = $1", [order.orderId]);
      await fx.q("ALTER TABLE orders ENABLE TRIGGER ALL");
      await returnFromGateway(order.authority);
      expect((await orderRow(order.orderId)).state).toBe("cancelled");
      expect((await casesOf(order.orderId)).map((c) => c.reason)).toEqual(["late_success"]);
      expect(await debits(order.orderId)).toHaveLength(0);
      expect(await count("notification_outbox")).toBe(0);
    });
  });

  // Pending orders (slice 8): expiry, the shopper's cancel, and a payment that arrives after the order ended (matrix C13, C14).
  const minutesAfter = (n: number) => new Date(T0.getTime() + n * 60_000);
  const expire = (scope = {}) => expireDueIntents({ db: fx.db, now: () => clock }, scope);
  const cancel = (orderId: string, as = userId) => cancelPendingOrder({ db: fx.db, userId: as, orderId, now: () => clock, correlationId: "req-cancel" });
  const holdRow = async (orderId: string) => (await fx.q("SELECT * FROM wallet_holds WHERE order_id = $1", [orderId]))[0];
  const reservationRow = async (orderId: string) => (await fx.q("SELECT * FROM discount_reservations WHERE order_id = $1", [orderId]))[0];
  const usedCount = async (id: string) => Number((await fx.q("SELECT used_count FROM discount_codes WHERE id = $1", [id]))[0].used_count);
  const historyOf = (orderId: string) => fx.q("SELECT from_state, to_state, actor_type, actor_user_id, reason FROM order_state_history WHERE order_id = $1 ORDER BY created_at, id", [orderId]);

  describe("expiry of a pending order", () => {
    it("expires at the deadline and not a moment before: order and intent expired (actor system), attempt superseded, hold and reservation released, a no_callback case", async () => {
      await fund(300_000);
      const { code, id } = await createDiscountFactory(fx.q).discount({ code: "TEN", percentage: 10, maxRedemptions: 5 });
      const order = await atTheBank({ discountCode: code });
      expect(await usedCount(id)).toBe(1);

      clock = new Date(minutesAfter(25).getTime() - 1);
      expect(await expire()).toEqual({ expired: 0, noCallbackCases: 0, unknownCases: 0 });
      expect((await orderRow(order.orderId)).state).toBe("pending_payment");

      clock = minutesAfter(25);
      expect(await expire()).toEqual({ expired: 1, noCallbackCases: 1, unknownCases: 0 });
      expect((await orderRow(order.orderId)).state).toBe("expired");
      expect((await intentOf(order.orderId)).status).toBe("expired");
      expect(await historyOf(order.orderId)).toEqual([
        { from_state: null, to_state: "pending_payment", actor_type: "user", actor_user_id: userId, reason: null },
        { from_state: "pending_payment", to_state: "expired", actor_type: "system", actor_user_id: null, reason: "payment_deadline" },
      ]);
      const [attempt] = await attemptsOf(order.orderId);
      expect(attempt).toMatchObject({ status: "superseded", is_current: false });
      // The funds and the code are free again, whatever the bank may still report.
      expect(await holdRow(order.orderId)).toMatchObject({ status: "released", resolved_at: expect.any(Date) });
      expect(await walletRow()).toMatchObject({ posted_balance_toman: "300000", held_total_toman: "0" });
      expect(await reservationRow(order.orderId)).toMatchObject({ status: "released", resolved_at: expect.any(Date) });
      expect(await usedCount(id)).toBe(0);
      expect(await debits(order.orderId)).toHaveLength(0);
      const cases = await casesOf(order.orderId);
      expect(cases).toHaveLength(1);
      expect(cases[0]).toMatchObject({ reason: "no_callback", status: "open", intent_kind: "order", payment_attempt_id: attempt.id });
      expect(await outcomeOf(order.orderId)).toMatchObject({ outcome: "ended", canContinue: false, canCancel: false, deadlineAt: null });
    });

    it("is idempotent: a second run, and a run in parallel, change nothing more and open no second case", async () => {
      await fund(300_000);
      const order = await atTheBank();
      clock = minutesAfter(26);
      const runs = await Promise.all([expire(), expire()]);
      expect(runs.reduce((sum, run) => sum + run.expired, 0)).toBe(1);
      expect(await expire()).toEqual({ expired: 0, noCallbackCases: 0, unknownCases: 0 });
      expect(await casesOf(order.orderId)).toHaveLength(1);
      expect((await historyOf(order.orderId)).filter((row) => row.to_state === "expired")).toHaveLength(1);
      expect(await walletRow()).toMatchObject({ held_total_toman: "0" });
    });

    it("expires several due orders, each with its own hold released", async () => {
      await fund(300_000);
      const first = await atTheBank({ lines: [{ perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 400_000 }] });
      const second = await atTheBank({ lines: [{ perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 400_000 }] });
      clock = minutesAfter(26);
      expect(await expire()).toMatchObject({ expired: 2 });
      expect((await orderRow(first.orderId)).state).toBe("expired");
      expect((await orderRow(second.orderId)).state).toBe("expired");
      expect(await walletRow()).toMatchObject({ posted_balance_toman: "300000", held_total_toman: "0" });
    });

    it("opens no case for an attempt the bank already reported as failed", async () => {
      const order = await atTheBank();
      await returnFromGateway(order.authority, "NOK");
      clock = minutesAfter(26);
      expect(await expire()).toEqual({ expired: 1, noCallbackCases: 0, unknownCases: 0 });
      expect((await orderRow(order.orderId)).state).toBe("expired");
      expect(await casesOf(order.orderId)).toHaveLength(0);
    });

    it("leaves an order alone while a verification claimed before the deadline is within its 120 s grace, then opens an unknown case", async () => {
      await fund(300_000);
      const order = await atTheBank();
      // A verification was taken just before the deadline and has no recorded outcome.
      await fx.q("UPDATE payment_attempts SET verification_started_at = $1, callback_received_at = $1 WHERE intent_id = (SELECT id FROM payment_intents WHERE order_id = $2)", [new Date(minutesAfter(25).getTime() - 1000), order.orderId]);
      clock = new Date(minutesAfter(25).getTime() + 60_000);
      expect(await expire()).toEqual({ expired: 0, noCallbackCases: 0, unknownCases: 0 });
      expect((await orderRow(order.orderId)).state).toBe("pending_payment");
      expect(await holdRow(order.orderId)).toMatchObject({ status: "active" });
      clock = new Date(minutesAfter(25).getTime() + 125_000);
      expect(await expire()).toEqual({ expired: 1, noCallbackCases: 0, unknownCases: 1 });
      expect((await casesOf(order.orderId)).map((row) => row.reason)).toEqual(["unknown"]);
      expect(await holdRow(order.orderId)).toMatchObject({ status: "released" });
    });

    it("does not touch a paid order, whether the bank or the wallet paid it", async () => {
      const paying = await atTheBank();
      script(paying.authority, "success");
      await returnFromGateway(paying.authority);
      await fund(2_000_000);
      const walletPaid = await quoteAndPlace();
      expect(walletPaid.status).toBe("paid");
      clock = minutesAfter(60);
      expect(await expire()).toEqual({ expired: 0, noCallbackCases: 0, unknownCases: 0 });
      expect((await orderRow(walletPaid.orderId)).state).toBe("paid");
      expect((await orderRow(paying.orderId)).state).toBe("paid");
    });

    it("runs lazily on the shopper's reads and actions: the result read, continue and cancel", async () => {
      await fund(300_000);
      const read = await atTheBank();
      clock = minutesAfter(26);
      expect(await outcomeOf(read.orderId)).toMatchObject({ outcome: "ended", canContinue: false, canCancel: false });
      expect((await orderRow(read.orderId)).state).toBe("expired");
      expect(await holdRow(read.orderId)).toMatchObject({ status: "released" });

      clock = T0;
      const again = await atTheBank();
      clock = minutesAfter(26);
      expect(await failure(continueOrderPayment({ db: fx.db, userId, orderId: again.orderId, payment, now: () => clock }))).toMatchObject({ statusCode: 409, data: { code: "order_not_payable" } });
      expect((await orderRow(again.orderId)).state).toBe("expired");

      clock = T0;
      const third = await atTheBank();
      clock = minutesAfter(26);
      expect(await failure(cancel(third.orderId))).toMatchObject({ statusCode: 409, data: { code: "order_not_cancellable" } });
      expect((await orderRow(third.orderId)).state).toBe("expired");
    });

    it("does not expire another shopper's order when a stranger reads it", async () => {
      const order = await atTheBank();
      clock = minutesAfter(26);
      const stranger = await fx.user();
      expect(await failure(getPaymentOutcome({ db: fx.db, userId: stranger, orderId: order.orderId, now: () => clock }))).toMatchObject({ statusCode: 404 });
      expect((await orderRow(order.orderId)).state).toBe("pending_payment");
    });
  });

  describe("a payment that arrives after the order ended (C13)", () => {
    it("after expiry: recorded, never verified, superseded_success on OK, the order unchanged, the ended outcome", async () => {
      await fund(300_000);
      const order = await atTheBank();
      script(order.authority, "success");
      clock = minutesAfter(26);
      await expire();
      const redirect = await returnFromGateway(order.authority);
      expect(redirect.location).toBe(`/en/checkout/result/${order.orderId}`);
      expect(verifyCalls).toHaveLength(0);
      expect((await orderRow(order.orderId)).state).toBe("expired");
      // The earlier no_callback case is upgraded in place, never a second one.
      expect((await casesOf(order.orderId)).map((row) => row.reason)).toEqual(["superseded_success"]);
      expect(await debits(order.orderId)).toHaveLength(0);
      expect(await holdRow(order.orderId)).toMatchObject({ status: "released" });
      expect(await count("notification_outbox")).toBe(0);
      expect(await outcomeOf(order.orderId)).toMatchObject({ outcome: "ended" });
    });

    it("after the shopper cancelled: recorded, never verified, superseded_success on OK, the order stays cancelled", async () => {
      const order = await atTheBank();
      script(order.authority, "success");
      await cancel(order.orderId);
      await returnFromGateway(order.authority);
      expect(verifyCalls).toHaveLength(0);
      expect((await orderRow(order.orderId)).state).toBe("cancelled");
      expect((await casesOf(order.orderId)).map((row) => row.reason)).toEqual(["superseded_success"]);
      expect(await outcomeOf(order.orderId)).toMatchObject({ outcome: "ended" });
    });

    it("a NOK after the order ended opens no case and verifies nothing", async () => {
      const order = await atTheBank();
      await cancel(order.orderId);
      await returnFromGateway(order.authority, "NOK");
      expect(verifyCalls).toHaveLength(0);
      expect((await casesOf(order.orderId)).map((row) => row.reason)).toEqual(["no_callback"]);
    });

    it("a verification claimed before the deadline still completes after it, within the grace", async () => {
      await fund(300_000);
      const order = await atTheBank();
      script(order.authority, "success");
      clock = new Date(minutesAfter(25).getTime() - 1000);
      tamper = (result) => {
        clock = new Date(minutesAfter(25).getTime() + 30_000); // the verification outlived the deadline
        return result;
      };
      await returnFromGateway(order.authority);
      expect(verifyCalls).toHaveLength(1);
      expect((await orderRow(order.orderId)).state).toBe("paid");
      expect(await debits(order.orderId)).toHaveLength(1);
      expect(await casesOf(order.orderId)).toHaveLength(0);
    });
  });

  describe("the shopper cancels a pending order (C14)", () => {
    it("cancels in one transaction: order (actor user) and intent cancelled, attempt superseded, hold and reservation released once", async () => {
      await fund(300_000);
      const { code, id } = await createDiscountFactory(fx.q).discount({ code: "TEN", percentage: 10, maxRedemptions: 5 });
      const order = await atTheBank({ discountCode: code });
      expect(await walletRow()).toMatchObject({ held_total_toman: "300000" });
      expect(await outcomeOf(order.orderId)).toMatchObject({ canCancel: true });

      await cancel(order.orderId);
      expect((await orderRow(order.orderId)).state).toBe("cancelled");
      expect((await intentOf(order.orderId)).status).toBe("cancelled");
      expect(await historyOf(order.orderId)).toEqual([
        { from_state: null, to_state: "pending_payment", actor_type: "user", actor_user_id: userId, reason: null },
        { from_state: "pending_payment", to_state: "cancelled", actor_type: "user", actor_user_id: userId, reason: "shopper_cancelled" },
      ]);
      expect((await attemptsOf(order.orderId))[0]).toMatchObject({ status: "superseded", is_current: false });
      expect(await holdRow(order.orderId)).toMatchObject({ status: "released", resolved_at: expect.any(Date) });
      expect(await walletRow()).toMatchObject({ posted_balance_toman: "300000", held_total_toman: "0" });
      expect(await reservationRow(order.orderId)).toMatchObject({ status: "released" });
      expect(await usedCount(id)).toBe(0);
      expect(await debits(order.orderId)).toHaveLength(0);
      // The redirected attempt never returned: a case stays visible, holding nothing.
      expect((await casesOf(order.orderId)).map((row) => row.reason)).toEqual(["no_callback"]);
      expect(await outcomeOf(order.orderId)).toMatchObject({ outcome: "ended", canCancel: false, canContinue: false });
    });

    it("frees the code for the shopper's next order and the funds for the next quote", async () => {
      await fund(300_000);
      const { code } = await createDiscountFactory(fx.q).discount({ code: "ONCE", percentage: 10, maxRedemptions: 1 });
      const order = await atTheBank({ discountCode: code });
      expect((await quote({ discountCode: code })).discountError).toEqual({ code: "discount_already_used" });
      await cancel(order.orderId);
      expect((await quote({ discountCode: code })).discount).toMatchObject({ code: "ONCE" });
      expect(await quote()).toMatchObject({ walletContributionToman: 300_000 });
    });

    it("frees one of the three open-order slots", async () => {
      const lines = [{ perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 400_000 }];
      const a = await atTheBank({ lines });
      await atTheBank({ lines });
      await atTheBank({ lines });
      expect(await failure(quoteAndPlace({ lines }))).toMatchObject({ statusCode: 409, data: { code: "order_open_limit" } });
      await cancel(a.orderId);
      expect((await quoteAndPlace({ lines })).status).toBe("pending_payment");
    });

    it("cancels an order whose payment never started, with no attempt to supersede and no case", async () => {
      failInitiate = true;
      const order = await quoteAndPlace();
      expect(order.paymentStartFailed).toBe(true);
      await cancel(order.orderId);
      expect((await orderRow(order.orderId)).state).toBe("cancelled");
      expect(await casesOf(order.orderId)).toHaveLength(0);
    });

    it("cancels an order after a failed bank return without opening a case", async () => {
      const order = await atTheBank();
      await returnFromGateway(order.authority, "NOK");
      expect(await outcomeOf(order.orderId)).toMatchObject({ outcome: "not_completed", canCancel: true });
      await cancel(order.orderId);
      expect((await orderRow(order.orderId)).state).toBe("cancelled");
      expect(await casesOf(order.orderId)).toHaveLength(0);
    });

    it("is allowed while the payment is under review (an unknown outcome has been recorded) and releases the funds anyway", async () => {
      await fund(300_000);
      const order = await atTheBank();
      script(order.authority, "unknown");
      await returnFromGateway(order.authority);
      expect(await outcomeOf(order.orderId)).toMatchObject({ outcome: "under_review", canCancel: true });
      await cancel(order.orderId);
      expect((await orderRow(order.orderId)).state).toBe("cancelled");
      expect(await holdRow(order.orderId)).toMatchObject({ status: "released" });
      // The case stays, separate from the released funds.
      expect((await casesOf(order.orderId)).map((row) => [row.reason, row.status])).toEqual([["unknown", "open"]]);
    });

    it("refuses a second cancel, a paid order, a wallet-paid order and another shopper's order", async () => {
      await fund(300_000);
      const order = await atTheBank();
      await cancel(order.orderId);
      expect(await failure(cancel(order.orderId))).toMatchObject({ statusCode: 409, data: { code: "order_not_cancellable" } });
      expect(await walletRow()).toMatchObject({ held_total_toman: "0" });

      const paid = await atTheBank();
      script(paid.authority, "success");
      await returnFromGateway(paid.authority);
      expect(await failure(cancel(paid.orderId))).toMatchObject({ statusCode: 409, data: { code: "order_not_cancellable" } });
      const pending = await atTheBank();

      await fx.q("UPDATE wallet_accounts SET posted_balance_toman = 5000000 WHERE user_id = $1", [userId]);
      const walletPaid = await quoteAndPlace();
      expect(walletPaid.status).toBe("paid");
      expect(await failure(cancel(walletPaid.orderId))).toMatchObject({ statusCode: 409, data: { code: "order_not_cancellable" } });

      const stranger = await fx.user();
      expect(await failure(cancel(pending.orderId, stranger))).toMatchObject({ statusCode: 404 });
      expect((await orderRow(pending.orderId)).state).toBe("pending_payment");
    });

    it("answers 409 payment_in_progress while a verification is claimed, and the payment then settles", async () => {
      await fund(300_000);
      const order = await atTheBank();
      script(order.authority, "success");
      verifyDelayMs = 150;
      const returning = returnFromGateway(order.authority);
      await vi.waitFor(() => expect(verifyCalls).toHaveLength(1));
      expect(await outcomeOf(order.orderId)).toMatchObject({ canCancel: false });
      expect(await failure(cancel(order.orderId))).toMatchObject({ statusCode: 409, data: { code: "payment_in_progress" } });
      await returning;
      expect((await orderRow(order.orderId)).state).toBe("paid");
      expect(await debits(order.orderId)).toHaveLength(1);
      expect(await holdRow(order.orderId)).toMatchObject({ status: "consumed" });
    });

    it("a cancel racing a callback: it settles first, or the payment goes to reconciliation after, never both", async () => {
      await fund(300_000);
      for (let round = 0; round < 6; round += 1) {
        await fx.q("UPDATE wallet_accounts SET posted_balance_toman = 300000 WHERE user_id = $1", [userId]);
        const order = await atTheBank();
        script(order.authority, "success");
        const [callback, cancelled] = await Promise.allSettled([returnFromGateway(order.authority), cancel(order.orderId)]);
        expect(callback.status).toBe("fulfilled");
        const state = (await orderRow(order.orderId)).state;
        const reasons = (await casesOf(order.orderId)).map((row) => row.reason);
        if (state === "paid") {
          expect(cancelled.status).toBe("rejected");
          expect((cancelled as PromiseRejectedResult).reason).toMatchObject({ statusCode: 409 });
          expect(reasons).toEqual([]);
          expect(await debits(order.orderId)).toHaveLength(1);
        } else {
          expect(state).toBe("cancelled");
          expect(cancelled.status).toBe("fulfilled");
          expect(reasons).toEqual(["superseded_success"]);
          expect(await debits(order.orderId)).toHaveLength(0);
          expect(await holdRow(order.orderId)).toMatchObject({ status: "released" });
        }
        // Whoever won, the order is not left half-way.
        expect(["paid", "cancelled"]).toContain(state);
        expect(await walletRow()).toMatchObject({ held_total_toman: "0" });
      }
    });

    it("two parallel cancels release the hold once", async () => {
      await fund(300_000);
      const order = await atTheBank();
      const results = await Promise.allSettled([cancel(order.orderId), cancel(order.orderId)]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ statusCode: 409, data: { code: "order_not_cancellable" } });
      expect(await walletRow()).toMatchObject({ posted_balance_toman: "300000", held_total_toman: "0" });
    });

    it("continue payment after 3 redirects is refused with order_redirect_limit, and cancel still works", async () => {
      const order = await atTheBank();
      await continueOrderPayment({ db: fx.db, userId, orderId: order.orderId, payment, now: () => clock });
      await continueOrderPayment({ db: fx.db, userId, orderId: order.orderId, payment, now: () => clock });
      expect(await failure(continueOrderPayment({ db: fx.db, userId, orderId: order.orderId, payment, now: () => clock }))).toMatchObject({ statusCode: 409, data: { code: "order_redirect_limit" } });
      expect(await outcomeOf(order.orderId)).toMatchObject({ canContinue: false, canCancel: true });
      await cancel(order.orderId);
      expect((await orderRow(order.orderId)).state).toBe("cancelled");
      // Only the current attempt is a candidate: the first two were superseded long before.
      expect((await casesOf(order.orderId)).map((row) => row.reason)).toEqual(["no_callback"]);
    });

    it("single-link provider: failed start consumes no redirect, concurrent retries issue at most one link, and definitive failure keeps order cancellable", async () => {
      await fund(300_000);
      const singleState = createMockGatewayState();
      const innerSingle = createMockPaymentProvider(singleState, undefined, { maxRedirects: 1 });
      let failFirst = true;
      let issuedCalls = 0;
      const singleProvider: PaymentProvider = {
        ...innerSingle,
        name: "single_link",
        async initiate(req) {
          issuedCalls += 1;
          if (failFirst) {
            failFirst = false;
            return { ok: false, provider: "single_link", diagnostic: "timeout" };
          }
          return innerSingle.initiate(req);
        },
      };
      const singlePayment = () => ({ provider: singleProvider, callbackUrl: CALLBACK, now: () => clock });
      const singleOutcome = (orderId: string) => getPaymentOutcome({ db: fx.db, userId, orderId, now: () => clock, maxRedirects: () => 1 });

      // First start fails: no redirect consumed, deadline stays +15 min, wallet hold stays intact, retryable
      const token = (await quote()).token!;
      const placed = await placeOrder({ db: fx.db, userId, now: () => clock, newToken, payment: singlePayment }, { ...request(), token });
      expect(placed.order.paymentStartFailed).toBe(true);
      const intentAfterFail = await intentRow(placed.order.orderId);
      expect(intentAfterFail.redirect_count).toBe(0);
      expect(intentAfterFail.deadline_at).toEqual(minutes(15));
      expect(await walletRow()).toMatchObject({ held_total_toman: "300000" });
      expect(await singleOutcome(placed.order.orderId)).toMatchObject({ outcome: "not_completed", startFailed: true, canContinue: true, canCancel: true });

      // Two concurrent retries race under the intent lock: exactly one succeeds, deadline extends once to +25 min
      const [r1, r2] = await Promise.allSettled([
        continueOrderPayment({ db: fx.db, userId, orderId: placed.order.orderId, payment: singlePayment, now: () => clock }),
        continueOrderPayment({ db: fx.db, userId, orderId: placed.order.orderId, payment: singlePayment, now: () => clock }),
      ]);
      const ok = [r1, r2].filter((r) => r.status === "fulfilled");
      const rej = [r1, r2].filter((r): r is PromiseRejectedResult => r.status === "rejected");
      expect(ok).toHaveLength(1);
      expect(rej).toHaveLength(1);
      expect(rej[0]!.reason).toMatchObject({ statusCode: 409, data: { code: "order_redirect_limit" } });
      expect(issuedCalls).toBe(2);
      const intentIssued = await intentRow(placed.order.orderId);
      expect(intentIssued.redirect_count).toBe(1);
      expect(intentIssued.deadline_at).toEqual(minutes(25));
      expect(await singleOutcome(placed.order.orderId)).toMatchObject({ outcome: "pending", canContinue: false, canCancel: true });

      // Another retry after issuance (or after a lost response) is refused without extending deadline
      expect(await failure(continueOrderPayment({ db: fx.db, userId, orderId: placed.order.orderId, payment: singlePayment, now: () => clock }))).toMatchObject({
        statusCode: 409,
        data: { code: "order_redirect_limit" },
      });
      expect((await intentRow(placed.order.orderId)).deadline_at).toEqual(minutes(25));

      // Cancel still releases the hold so the shopper can start a fresh checkout
      await cancel(placed.order.orderId);
      expect((await orderRow(placed.order.orderId)).state).toBe("cancelled");
      expect(await walletRow()).toMatchObject({ held_total_toman: "0" });
    });

    it("Zibal checkout: settles mixed wallet + bank order once via HTTP fake, survives gateway switch, and protects ownership", async () => {
      await fund(300_000);
      const { code } = await createDiscountFactory(fx.q).discount({ percentage: 10, maxRedemptions: 1 });
      const zibalFake = createZibalFake({ largeIds: true });
      const zibal = createZibalProvider({ merchantId: "zibal-checkout-merchant", maxAmountToman: 600_000, timeoutMs: 100 }, { fetch: zibalFake.fetch });
      const zibalPayment = () => ({ provider: zibal, callbackUrl: "https://shop.test/api/v1/payments/callback/zibal", now: () => clock });

      // 800,000 merchandise - 80,000 discount + 50,000 delivery = 770,000 total; 300,000 wallet + 470,000 bank (fits 600,000 cap)
      const q = await quoteCheckout({ db: fx.db, userId, now: () => clock, newToken, gatewayLimits: { minToman: 1_000, maxToman: 600_000 } }, request({ discountCode: code, locale: "fa" }));
      expect(q).toMatchObject({ payableTotalToman: 770_000, walletContributionToman: 300_000, gatewayAmountToman: 470_000 });

      const placed = await placeOrder({ db: fx.db, userId, now: () => clock, newToken, payment: zibalPayment }, { ...request({ discountCode: code, locale: "fa" }), token: q.token! });
      expect(placed.order.status).toBe("pending_payment");
      expect(placed.order.redirectUrl).toMatch(/^https:\/\/gateway\.zibal\.ir\/start\/9007199254740993001$/);

      const [attempt] = await attemptsOf(placed.order.orderId);
      expect(attempt).toMatchObject({ provider: "zibal", amount_toman: "470000" });

      // Parallel callbacks (including unsigned failure + success) after switching active gateway back to mock: verifies once and settles once
      const resolveAfterSwitch = (name: string) => (name === "zibal" ? zibal : provider);
      const [cb1, cb2] = await Promise.all([
        handleGatewayReturn("zibal", { trackId: attempt!.authority, success: "0", orderId: attempt!.id }, { db: fx.db, now: () => clock, resolveProvider: resolveAfterSwitch }),
        handleGatewayReturn("zibal", { trackId: attempt!.authority, success: "1", orderId: attempt!.id }, { db: fx.db, now: () => clock, resolveProvider: resolveAfterSwitch }),
      ]);
      expect(cb1.location).toBe(`/checkout/result/${placed.order.orderId}`);
      expect(cb2.location).toBe(`/checkout/result/${placed.order.orderId}`);
      expect(zibalFake.calls.filter((c) => c.url.endsWith("/v1/verify"))).toHaveLength(1);

      expect((await orderRow(placed.order.orderId)).state).toBe("paid");
      expect(await debits(placed.order.orderId)).toHaveLength(1);
      expect(await walletRow()).toMatchObject({ posted_balance_toman: "0", held_total_toman: "0" });
      expect(await count("notification_outbox")).toBe(1);
      expect(await getPaymentOutcome({ db: fx.db, userId, orderId: placed.order.orderId, now: () => clock, maxRedirects: () => 1 })).toMatchObject({
        outcome: "paid",
        payableTotalToman: 770_000,
        walletToman: 300_000,
        canContinue: false,
      });

      // Another shopper cannot read the order outcome (404)
      const stranger = await fx.user();
      expect(await failure(getPaymentOutcome({ db: fx.db, userId: stranger, orderId: placed.order.orderId, now: () => clock }))).toMatchObject({ statusCode: 404 });
    });

    it("Zibal checkout: early 202 enters individual review, and cancellation/expiry releases wallet hold and discount reservation without reopening", async () => {
      await fund(300_000);
      const { code } = await createDiscountFactory(fx.q).discount({ percentage: 10, maxRedemptions: 1 });
      const zibalFake = createZibalFake();
      const zibal = createZibalProvider({ merchantId: "zibal-checkout-merchant", maxAmountToman: 100_000_000, timeoutMs: 100 }, { fetch: zibalFake.fetch });
      const zibalPayment = () => ({ provider: zibal, callbackUrl: "https://shop.test/api/v1/payments/callback/zibal", now: () => clock });

      const q = await quote({ discountCode: code });
      const placed = await placeOrder({ db: fx.db, userId, now: () => clock, newToken, payment: zibalPayment }, { ...request({ discountCode: code }), token: q.token! });
      const [attempt] = await attemptsOf(placed.order.orderId);
      zibalFake.script(attempt!.authority as string, "early_202");

      await handleGatewayReturn("zibal", { trackId: attempt!.authority, success: "0", orderId: attempt!.id }, { db: fx.db, now: () => clock, resolveProvider: () => zibal });
      expect(await getPaymentOutcome({ db: fx.db, userId, orderId: placed.order.orderId, now: () => clock, maxRedirects: () => 1 })).toMatchObject({
        outcome: "under_review",
        canContinue: false,
        canCancel: true,
      });
      expect((await casesOf(placed.order.orderId)).map((r) => r.reason)).toEqual(["unknown"]);

      // Cancelling releases hold and discount reservation while keeping the reconciliation case separate
      await cancel(placed.order.orderId);
      expect((await orderRow(placed.order.orderId)).state).toBe("cancelled");
      expect(await walletRow()).toMatchObject({ posted_balance_toman: "300000", held_total_toman: "0" });
      expect(await count("discount_reservations", "status = 'released'")).toBe(1);

      // A late success signal after cancellation never reopens the order or triggers a second verify
      zibalFake.script(attempt!.authority as string, "ok");
      await handleGatewayReturn("zibal", { trackId: attempt!.authority, success: "1", orderId: attempt!.id }, { db: fx.db, now: () => clock, resolveProvider: () => zibal });
      expect((await orderRow(placed.order.orderId)).state).toBe("cancelled");
      expect(zibalFake.calls.filter((c) => c.url.endsWith("/v1/verify"))).toHaveLength(1);
    });
  });
});
