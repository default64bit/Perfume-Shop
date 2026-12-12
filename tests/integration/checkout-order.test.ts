// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { quoteCheckout } from "../../server/services/checkout-quote.service";
import { createPromotion } from "../../server/services/admin-promotions.service";
import { createMockGatewayState, createMockPaymentProvider } from "../../server/payments/mock-provider";
import { placeOrder } from "../../server/services/checkout-order.service";
import { promotionCreateSchema } from "../../shared/schemas/admin-promotions";
import type { CheckoutQuoteRequest } from "../../shared/schemas/checkout-quote";
import { createAddressFactory } from "../fixtures/address-factory";
import { createDiscountFactory } from "../fixtures/discount-factory";
import { createOrderFactory } from "../fixtures/order-factory";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Placing a wallet-only order (checkout spec "Order creation"; orders spec; matrix C5 to C10 for the wallet path).
dbSuite("placing a wallet-only order", () => {
  const fx = useCatalogFixtures();
  const addressesFactory = () => createAddressFactory(fx.q);
  const walletFactory = () => createWalletFactory(fx.q);
  const discountFactory = () => createDiscountFactory(fx.q);
  const orderFactory = () => createOrderFactory(fx.q);

  let userId: string;
  let addressId: string;
  let perfumeId: string;
  let sizeId: string;
  // The real clock: orders get their creation time from the database, and the hourly window compares the two.
  const NOW = new Date();
  const OWN_PHONE = "+989121110000";

  const setSettings = (fee: number | null, threshold: number | null, giftWrap: number | null) =>
    fx.q("UPDATE shop_settings SET delivery_fee_toman = $1, free_delivery_threshold_toman = $2, gift_wrap_fee_toman = $3 WHERE id = 1", [fee, threshold, giftWrap]);
  const fund = (posted: number, forUser = userId, held = 0) => walletFactory().account({ userId: forUser, postedBalanceToman: posted, heldTotalToman: held });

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
  let tokens = 0;
  const newToken = () => `token-${(tokens += 1)}`;
  const quote = (overrides: Partial<CheckoutQuoteRequest> = {}, as = userId, now = NOW) => quoteCheckout({ db: fx.db, userId: as, now: () => now, newToken }, request(overrides));
  const place = (token: string, overrides: Partial<CheckoutQuoteRequest> = {}, as = userId, now = NOW) =>
    placeOrder({ db: fx.db, userId: as, now: () => now, newToken, correlationId: "req-1" }, { ...request(overrides), token });
  /** Quote, then place the same inputs: the happy path. */
  const quoteAndPlace = async (overrides: Partial<CheckoutQuoteRequest> = {}, as = userId) => place((await quote(overrides, as)).token!, overrides, as);
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string; current?: Record<string, unknown>; retryAfter?: number } }) => error);
  const count = async (table: string, where = "true", params: unknown[] = []) => Number((await fx.q(`SELECT count(*) AS n FROM ${table} WHERE ${where}`, params))[0].n);

  const SCRATCH = ["notification_outbox", "notifications", "checkout_quotes", "discount_reservations", "discount_codes", "wallet_ledger_entries", "wallet_holds", "wallet_accounts", "payment_reconciliation_cases", "payment_attempts", "payment_intents", "order_state_history", "order_items", "orders", "addresses"];
  // The fixtures clear users before each test, so what points at users is cleared after the one before.
  afterEach(async () => {
    for (const table of SCRATCH) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  beforeEach(async () => {
    tokens = 0;
    await setSettings(50_000, 2_000_000, 30_000);
    await fx.q("UPDATE shop_settings SET revision = 1 WHERE id = 1");
    userId = await fx.user();
    await fx.q("UPDATE users SET phone_e164 = $2 WHERE id = $1", [userId, OWN_PHONE]);
    addressId = (await addressesFactory().address({ userId, isDefault: true })).id;
    const brand = await fx.brand("Brand");
    sizeId = await fx.size(50, true);
    perfumeId = (await fx.perfume({ brandId: brand, nameEn: "Amber", nameFa: "عنبر", prices: [[sizeId, 400_000]] })).id;
    await fund(5_000_000);
    // The permission the admin attention item names exists in a seeded database, not in a migrated one.
    await fx.q("INSERT INTO permissions (key) VALUES ('manage-order-fulfillment') ON CONFLICT DO NOTHING");
  });

  describe("a successful placement", () => {
    it("creates the order paid, with its snapshot, lines, history, wallet debit and notification rows, in one go", async () => {
      await fx.q("UPDATE users SET given_name = 'Old', family_name = 'Names' WHERE id = $1", [userId]);
      const result = await quoteAndPlace({ telephone: "021 1234 5678", giftWrap: true, locale: "fa" });
      expect(result.replay).toBe(false);
      expect(result.order).toMatchObject({ status: "paid" });
      const [order] = await fx.q("SELECT * FROM orders");
      expect(order).toMatchObject({
        id: result.order.orderId,
        user_id: userId,
        state: "paid",
        checkout_locale: "fa",
        purchaser_given_name: "Sara",
        purchaser_family_name: "Rad",
        purchaser_phone_snapshot: OWN_PHONE,
        extra_phone: "+982112345678",
        recipient_given_name: "Sara",
        recipient_family_name: "Rad",
        delivery_province: "tehran",
        merchandise_subtotal_toman: "800000",
        discount_toman: "0",
        delivery_base_fee_toman: "50000",
        free_delivery_threshold_toman: "2000000",
        qualifying_subtotal_toman: "800000",
        free_delivery_applied: false,
        delivery_charge_toman: "50000",
        gift_wrap_selected: true,
        gift_wrap_fee_toman: "30000",
        payable_total_toman: "880000",
      });
      expect(Number(order.order_number)).toBe(result.order.orderNumber);
      expect(order.paid_at).toBeInstanceOf(Date);
      const addressRow = (await fx.q("SELECT * FROM addresses WHERE id = $1", [addressId]))[0];
      expect(order).toMatchObject({ delivery_city: addressRow.city, delivery_postal_code: addressRow.postal_code, delivery_address_text: addressRow.address_text, recipient_phone: addressRow.recipient_phone });

      const items = await fx.q("SELECT * FROM order_items WHERE order_id = $1", [order.id]);
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ perfume_id: perfumeId, bottle_size_id: sizeId, perfume_name_en: "Amber", perfume_name_fa: "عنبر", size_ml: 50, unit_price_toman: "400000", quantity: 2, line_subtotal_toman: "800000" });
      expect(items[0].perfume_slug).toMatch(/^perfume-/);
      expect(items[0].image_object_key).toMatch(/^perfumes\/perfume-/);

      const history = await fx.q("SELECT from_state, to_state, actor_type, actor_user_id, correlation_id FROM order_state_history WHERE order_id = $1 ORDER BY created_at, id", [order.id]);
      expect(history).toEqual([
        { from_state: null, to_state: "pending_payment", actor_type: "user", actor_user_id: userId, correlation_id: "req-1" },
        { from_state: "pending_payment", to_state: "paid", actor_type: "system", actor_user_id: null, correlation_id: "req-1" },
      ]);

      const [debit] = await fx.q("SELECT * FROM wallet_ledger_entries WHERE order_id = $1", [order.id]);
      expect(debit).toMatchObject({ type: "order_debit", amount_toman: "-880000", balance_after_toman: "4120000", idempotency_key: `order:${order.id}` });
      expect((await fx.q("SELECT posted_balance_toman FROM wallet_accounts WHERE user_id = $1", [userId]))[0].posted_balance_toman).toBe("4120000");
      expect(await count("payment_intents", "user_id = $1", [userId])).toBe(0);
      expect(await count("wallet_holds")).toBe(0);

      const [quoteRow] = await fx.q("SELECT order_id FROM checkout_quotes");
      expect(quoteRow.order_id).toBe(order.id);

      // The paid SMS goes to the verified phone snapshot, in the checkout locale; the admin item is raised.
      const [sms] = await fx.q("SELECT * FROM notification_outbox");
      expect(sms).toMatchObject({ channel: "sms", event_key: "order.paid", locale: "fa", recipient: OWN_PHONE, source_entity_id: order.id, dedupe_key: `sms:order.paid:${order.id}` });
      expect(sms.tokens).toEqual([String(order.order_number).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!), "۸۸۰٬۰۰۰"]);
      const [attention] = await fx.q("SELECT * FROM notifications");
      expect(attention).toMatchObject({ type: "order.awaiting_processing", required_permission: "manage-order-fulfillment", source_entity_type: "order", source_entity_id: order.id, dedupe_key: `attention:order-paid:${order.id}` });
      expect(attention.tokens).toEqual([String(order.order_number), "880000"]);
      expect(attention.resolved_at).toBeNull();
    });

    it("snapshots the Recipient card's names and phone, and falls back to the purchaser's names and the address phone", async () => {
      await quoteAndPlace({ recipient: { givenName: "Mina", familyName: "Ahmadi", phone: "0935 111 2233" } });
      expect((await fx.q("SELECT recipient_given_name, recipient_family_name, recipient_phone FROM orders"))[0]).toEqual({ recipient_given_name: "Mina", recipient_family_name: "Ahmadi", recipient_phone: "+989351112233" });
      await fx.q("DELETE FROM notification_outbox");
      await quoteAndPlace();
      const rows = await fx.q("SELECT recipient_given_name, recipient_phone FROM orders ORDER BY order_number DESC LIMIT 1");
      expect(rows[0]).toEqual({ recipient_given_name: "Sara", recipient_phone: (await fx.q("SELECT recipient_phone FROM addresses WHERE id = $1", [addressId]))[0].recipient_phone });
    });

    it("saves the purchaser's names to an account that has none, and never overwrites existing ones", async () => {
      await quoteAndPlace();
      expect((await fx.q("SELECT given_name, family_name FROM users WHERE id = $1", [userId]))[0]).toEqual({ given_name: "Sara", family_name: "Rad" });
      await fx.q("UPDATE users SET given_name = 'Kept', family_name = 'Names' WHERE id = $1", [userId]);
      await quoteAndPlace({ givenName: "Other", familyName: "Person" });
      expect((await fx.q("SELECT given_name, family_name FROM users WHERE id = $1", [userId]))[0]).toEqual({ given_name: "Kept", family_name: "Names" });
      expect((await fx.q("SELECT purchaser_given_name FROM orders ORDER BY order_number DESC LIMIT 1"))[0].purchaser_given_name).toBe("Other");
    });

    it("makes delivery free at the threshold and snapshots the qualifying subtotal after discount", async () => {
      await setSettings(50_000, 700_000, null);
      const { code } = await discountFactory().discount({ code: "TEN", percentage: 10 });
      await quoteAndPlace({ discountCode: code });
      expect((await fx.q("SELECT free_delivery_applied, delivery_charge_toman, qualifying_subtotal_toman, payable_total_toman FROM orders"))[0]).toEqual({ free_delivery_applied: true, delivery_charge_toman: "0", qualifying_subtotal_toman: "720000", payable_total_toman: "720000" });
    });

    it("consumes the discount redemption atomically with the order: one consumed reservation, used_count up by one", async () => {
      const { code, id } = await discountFactory().discount({ code: "Spring10", percentage: 10, maxRedemptions: 5 });
      const result = await quoteAndPlace({ discountCode: code.toLowerCase() });
      expect((await fx.q("SELECT discount_code, discount_percentage, discount_qualifying_subtotal_toman, discount_toman, payable_total_toman FROM orders"))[0]).toEqual({
        discount_code: "Spring10",
        discount_percentage: 10,
        discount_qualifying_subtotal_toman: "800000",
        discount_toman: "80000",
        payable_total_toman: "770000",
      });
      const reservations = await fx.q("SELECT * FROM discount_reservations");
      expect(reservations).toHaveLength(1);
      expect(reservations[0]).toMatchObject({ discount_code_id: id, user_id: userId, order_id: result.order.orderId, status: "consumed" });
      expect(reservations[0].resolved_at).toBeInstanceOf(Date);
      expect((await fx.q("SELECT used_count FROM discount_codes WHERE id = $1", [id]))[0].used_count).toBe(1);
    });

    it("an order the wallet cannot pay in full is not settled here: it waits for the bank with its hold (the bank path has its own suite)", async () => {
      await fx.q("UPDATE wallet_accounts SET posted_balance_toman = 100000 WHERE user_id = $1", [userId]);
      const token = (await quote()).token!;
      const result = await place(token);
      expect(result.order).toMatchObject({ status: "pending_payment", paymentStartFailed: true });
      expect(await count("orders", "state = 'pending_payment'")).toBe(1);
      expect(await count("wallet_ledger_entries", "type = 'order_debit'")).toBe(0);
      expect(await count("wallet_holds", "status = 'active'")).toBe(1);
      expect(await count("notification_outbox")).toBe(0);
    });

    it("rejects missing contact fields with field errors and creates nothing", async () => {
      const token = (await quote()).token!;
      expect(await failure(place(token, { givenName: " " }))).toMatchObject({ statusCode: 400, data: { code: "validation_failed" } });
      expect(await count("orders")).toBe(0);
    });
  });

  describe("promotions in the order snapshot", () => {
    const promote = (over: Record<string, unknown> = {}) =>
      createPromotion({ db: fx.db, now: () => NOW }, { actorUserId: userId }, promotionCreateSchema.parse({ titleFa: "بهار", titleEn: "Spring", percentage: 25, startsAt: new Date(NOW.getTime() - 3_600_000).toISOString(), endsAt: new Date(NOW.getTime() + 3_600_000).toISOString(), enabled: true, target: { kind: "perfume", ids: [perfumeId] }, ...over }));
    let plainId: string;
    beforeEach(async () => {
      plainId = (await fx.perfume({ brandId: await fx.brand("Plain"), nameEn: "Plain", nameFa: "ساده", prices: [[sizeId, 150_000]] })).id;
    });
    const mixed = (extra: Partial<CheckoutQuoteRequest> = {}): Partial<CheckoutQuoteRequest> => ({
      lines: [{ perfumeId, sizeMl: 50, quantity: 2, lastSeenPriceToman: 400_000 }, { perfumeId: plainId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 150_000 }],
      ...extra,
    });

    it("keeps the price paid, the list price, the Promotion and both titles on each line, and the list subtotal and savings on the order", async () => {
      const promotion = await promote();
      await discountFactory().discount({ code: "TEN", percentage: 10 });
      await quoteAndPlace(mixed({ discountCode: "TEN" }));
      const items = await fx.q("SELECT perfume_id, unit_price_toman, list_unit_price_toman, promotion_id, promotion_title_fa, promotion_title_en, promotion_percentage, line_subtotal_toman FROM order_items ORDER BY unit_price_toman DESC");
      expect(items).toEqual([
        { perfume_id: perfumeId, unit_price_toman: "300000", list_unit_price_toman: "400000", promotion_id: promotion.id, promotion_title_fa: "بهار", promotion_title_en: "Spring", promotion_percentage: 25, line_subtotal_toman: "600000" },
        { perfume_id: plainId, unit_price_toman: "150000", list_unit_price_toman: "150000", promotion_id: null, promotion_title_fa: null, promotion_title_en: null, promotion_percentage: null, line_subtotal_toman: "150000" },
      ]);
      const [order] = await fx.q("SELECT merchandise_subtotal_toman, list_subtotal_toman, promotion_savings_toman, discount_toman, discount_qualifying_subtotal_toman, payable_total_toman FROM orders");
      // The code takes 10% of the non-promoted 150,000 only.
      expect(order).toEqual({ merchandise_subtotal_toman: "750000", list_subtotal_toman: "950000", promotion_savings_toman: "200000", discount_toman: "15000", discount_qualifying_subtotal_toman: "150000", payable_total_toman: "785000" });
    });

    it("stores equal list and paid prices and no Promotion when nothing is promoted", async () => {
      await quoteAndPlace();
      expect((await fx.q("SELECT unit_price_toman, list_unit_price_toman, promotion_id FROM order_items"))[0]).toEqual({ unit_price_toman: "400000", list_unit_price_toman: "400000", promotion_id: null });
      expect((await fx.q("SELECT list_subtotal_toman, merchandise_subtotal_toman, promotion_savings_toman FROM orders"))[0]).toEqual({ list_subtotal_toman: "800000", merchandise_subtotal_toman: "800000", promotion_savings_toman: "0" });
    });

    it("does not change when the Promotion is edited, disabled or renamed afterwards", async () => {
      const promotion = await promote();
      await quoteAndPlace();
      await fx.q("UPDATE promotions SET percentage = 40, title_en = 'Changed', title_fa = 'عوض', enabled = false WHERE id = $1", [promotion.id]);
      expect((await fx.q("SELECT unit_price_toman, list_unit_price_toman, promotion_title_en, promotion_percentage FROM order_items"))[0]).toEqual({ unit_price_toman: "300000", list_unit_price_toman: "400000", promotion_title_en: "Spring", promotion_percentage: 25 });
      expect((await fx.q("SELECT payable_total_toman FROM orders"))[0].payable_total_toman).toBe("650000");
    });

    it("a Promotion that starts or changes after the quote makes the token stale, and the fresh quote carries it", async () => {
      const token = (await quote()).token!;
      const promotion = await promote();
      const error = await failure(place(token));
      expect(error).toMatchObject({ statusCode: 409, data: { code: "quote_stale" } });
      expect(await count("orders")).toBe(0);
      const fresh = error!.data.current as { lines: { promotion: { id: string } | null }[]; token: string };
      expect(fresh.lines[0]!.promotion?.id).toBe(promotion.id);
      expect((await place(fresh.token)).order.status).toBe("paid");
    });

    it("decides the winner again inside the transaction: a better Promotion than the quoted one is never stored silently", async () => {
      await promote({ percentage: 10 });
      const token = (await quote()).token!;
      const better = await promote({ percentage: 30, titleEn: "Better" });
      expect(await failure(place(token))).toMatchObject({ statusCode: 409, data: { code: "quote_stale" } });
      expect(await count("order_items")).toBe(0);
      const result = await quoteAndPlace();
      expect(result.order.status).toBe("paid");
      expect((await fx.q("SELECT promotion_id, promotion_percentage, unit_price_toman FROM order_items"))[0]).toEqual({ promotion_id: better.id, promotion_percentage: 30, unit_price_toman: "280000" });
    });

    it("refuses to delete a Promotion an order used", async () => {
      const promotion = await promote();
      await quoteAndPlace();
      await expect(fx.q("DELETE FROM promotions WHERE id = $1", [promotion.id])).rejects.toThrow(/foreign key|order_items_promotion/);
    });

    it("the database refuses a line or order whose list price, savings or Promotion snapshot do not add up", async () => {
      await quoteAndPlace();
      await expect(fx.q("UPDATE order_items SET list_unit_price_toman = 500000")).rejects.toThrow(/order_items_promotion_snapshot/);
      await expect(fx.q("UPDATE orders SET promotion_savings_toman = 5")).rejects.toThrow(/orders_promotion_savings_consistent/);
    });
  });

  describe("a quote that no longer holds (C5, C6)", () => {
    const expectStale = async (token: string, overrides: Partial<CheckoutQuoteRequest> = {}) => {
      const error = await failure(place(token, overrides));
      expect(error).toMatchObject({ statusCode: 409, data: { code: "quote_stale" } });
      expect(await count("orders")).toBe(0);
      expect(await count("wallet_ledger_entries", "type = 'order_debit'")).toBe(0);
      const fresh = error!.data.current!;
      expect(fresh.token).toEqual(expect.any(String));
      expect(fresh.token).not.toBe(token);
      return fresh;
    };

    it("a price change answers quote_stale with a fresh quote at the new price, and creates nothing", async () => {
      const token = (await quote()).token!;
      await fx.q("UPDATE perfume_size_prices SET price_toman = 450_000 WHERE perfume_id = $1", [perfumeId]);
      const fresh = await expectStale(token);
      expect(fresh).toMatchObject({ merchandiseToman: 900_000, payableTotalToman: 950_000 });
      expect(fresh.lines[0]).toMatchObject({ priceChanged: true, previousPriceToman: 400_000, unitPriceToman: 450_000 });
      // The fresh quote's own token works.
      expect((await place(fresh.token)).order.status).toBe("paid");
    });

    it("a settings change (the revision) makes the token stale", async () => {
      const token = (await quote()).token!;
      await fx.q("UPDATE shop_settings SET delivery_fee_toman = 70000, revision = revision + 1 WHERE id = 1");
      const fresh = await expectStale(token);
      expect(fresh.delivery.chargeToman).toBe(70_000);
    });

    it("a changed code, address or recipient makes it stale", async () => {
      const { code } = await discountFactory().discount();
      const token = (await quote({ discountCode: code })).token!;
      await expectStale(token, { discountCode: null });
      const second = (await addressesFactory().address({ userId })).id;
      const token2 = (await quote()).token!;
      await expectStale(token2, { addressId: second });
      const token3 = (await quote()).token!;
      await fx.q("UPDATE addresses SET address_text = 'Moved' WHERE id = $1", [addressId]);
      await expectStale(token3);
    });

    it("a code disabled after the quote makes it stale, and the fresh quote says why", async () => {
      const { code, id } = await discountFactory().discount();
      const token = (await quote({ discountCode: code })).token!;
      await fx.q("UPDATE discount_codes SET enabled = false WHERE id = $1", [id]);
      const fresh = await expectStale(token, { discountCode: code });
      expect(fresh.discountError).toEqual({ code: "discount_invalid" });
    });

    it("a wallet change makes it stale, and only the split differs when the total is the same", async () => {
      await fx.q("UPDATE wallet_accounts SET posted_balance_toman = 880_000 WHERE user_id = $1", [userId]);
      const token = (await quote()).token!;
      await fx.q("UPDATE wallet_accounts SET posted_balance_toman = 500_000 WHERE user_id = $1", [userId]);
      const fresh = await expectStale(token);
      expect(fresh).toMatchObject({ payableTotalToman: 850_000, walletContributionToman: 500_000, gatewayAmountToman: 350_000 });
    });

    it("an expired token answers quote_expired with a fresh quote of the same total, and creates nothing", async () => {
      const token = (await quote()).token!;
      const error = await failure(place(token, {}, userId, new Date(NOW.getTime() + 5 * 60_000 + 1)));
      expect(error).toMatchObject({ statusCode: 409, data: { code: "quote_expired" } });
      expect(error!.data.current).toMatchObject({ payableTotalToman: 850_000, walletContributionToman: 850_000 });
      expect(error!.data.current!.token).not.toBe(token);
      expect(await count("orders")).toBe(0);
    });

    it("a token is good right up to its expiry", async () => {
      const token = (await quote()).token!;
      expect((await place(token, {}, userId, new Date(NOW.getTime() + 5 * 60_000 - 1))).order.status).toBe("paid");
    });

    it("an unpurchasable line rejects the placement like a quote", async () => {
      const token = (await quote()).token!;
      await fx.q("UPDATE perfumes SET status = 'archived' WHERE id = $1", [perfumeId]);
      expect(await failure(place(token))).toMatchObject({ statusCode: 409, data: { code: "cart_line_unavailable" } });
      expect(await count("orders")).toBe(0);
    });
  });

  describe("tokens belong to one order and one shopper (C7, C8)", () => {
    it("a replay by the same user answers with the same order and writes nothing more", async () => {
      const token = (await quote()).token!;
      const first = await place(token);
      const second = await place(token);
      expect(second.replay).toBe(true);
      expect(second.order).toEqual(first.order);
      expect(await count("orders")).toBe(1);
      expect(await count("wallet_ledger_entries", "type = 'order_debit'")).toBe(1);
      expect(await count("notification_outbox")).toBe(1);
      expect((await fx.q("SELECT posted_balance_toman FROM wallet_accounts WHERE user_id = $1", [userId]))[0].posted_balance_toman).toBe("4150000");
    });

    it("a replay works even after the token's five minutes, and even if prices changed since", async () => {
      const token = (await quote()).token!;
      const first = await place(token);
      await fx.q("UPDATE perfume_size_prices SET price_toman = 1_000_000 WHERE perfume_id = $1", [perfumeId]);
      const later = await place(token, {}, userId, new Date(NOW.getTime() + 3_600_000));
      expect(later).toEqual({ replay: true, order: first.order });
    });

    it("the same token sent twice in parallel makes one order, one debit, one SMS and one reservation", async () => {
      const { code, id } = await discountFactory().discount({ maxRedemptions: 3 });
      const token = (await quote({ discountCode: code })).token!;
      const results = await Promise.all([place(token, { discountCode: code }), place(token, { discountCode: code })]);
      expect(results.map((r) => r.replay).sort()).toEqual([false, true]);
      expect(results[0]!.order).toEqual(results[1]!.order);
      expect(await count("orders")).toBe(1);
      expect(await count("wallet_ledger_entries", "type = 'order_debit'")).toBe(1);
      expect(await count("notification_outbox")).toBe(1);
      expect(await count("discount_reservations")).toBe(1);
      expect((await fx.q("SELECT used_count FROM discount_codes WHERE id = $1", [id]))[0].used_count).toBe(1);
    });

    it("another shopper's token is 404, an unknown one too, and nothing is created", async () => {
      const stranger = await fx.user();
      await fund(5_000_000, stranger);
      const strangerAddress = (await addressesFactory().address({ userId: stranger, isDefault: true })).id;
      const token = (await quote()).token!;
      const attempt = placeOrder({ db: fx.db, userId: stranger, now: () => NOW, newToken }, { ...request({ addressId: strangerAddress }), token });
      expect(await failure(attempt)).toMatchObject({ statusCode: 404 });
      expect(await failure(place("no-such-token"))).toMatchObject({ statusCode: 404 });
      expect(await count("orders")).toBe(0);
    });
  });

  describe("open-order and hourly limits (C9)", () => {
    it("allows three pending orders and refuses the fourth with order_open_limit; cancelling one frees a slot", async () => {
      const orders = orderFactory();
      const pending = [await orders.order({ userId }), await orders.order({ userId }), await orders.order({ userId })];
      const token = (await quote()).token!;
      expect(await failure(place(token))).toMatchObject({ statusCode: 409, data: { code: "order_open_limit" } });
      expect(await count("orders")).toBe(3);
      await fx.q("ALTER TABLE orders DISABLE TRIGGER ALL");
      await fx.q("UPDATE orders SET state = 'cancelled' WHERE id = $1", [pending[0]!.id]);
      await fx.q("ALTER TABLE orders ENABLE TRIGGER ALL");
      expect((await place(token)).order.status).toBe("paid");
    });

    it("counts only pending orders toward the open limit", async () => {
      const orders = orderFactory();
      for (let n = 0; n < 3; n += 1) await orders.order({ userId, state: "paid" });
      expect((await quoteAndPlace()).order.status).toBe("paid");
    });

    it("refuses the eleventh creation in a rolling hour with 429 and when to retry, and old orders leave the window", async () => {
      const orders = orderFactory();
      for (let n = 0; n < 10; n += 1) await orders.order({ userId, state: "paid", createdAt: new Date(NOW.getTime() - (50 - n) * 60_000) });
      const token = (await quote()).token!;
      const error = await failure(place(token));
      expect(error).toMatchObject({ statusCode: 429, data: { code: "order_rate_limited" } });
      // The oldest counted creation (50 minutes ago) leaves the window in 10 minutes.
      expect(error!.data.retryAfter).toBe(600);
      expect(await count("orders")).toBe(10);
      const later = new Date(NOW.getTime() + 601_000);
      expect((await place((await quote({}, userId, later)).token!, {}, userId, later)).order.status).toBe("paid");
    });
  });

  describe("concurrency (C10)", () => {
    it("two checkouts racing for one wallet: one is placed, the other goes stale on the changed balance; never overspent", async () => {
      await fx.q("UPDATE wallet_accounts SET posted_balance_toman = 900_000 WHERE user_id = $1", [userId]);
      const a = (await quote()).token!;
      const b = (await quote()).token!;
      const results = await Promise.allSettled([place(a), place(b)]);
      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]!.reason).toMatchObject({ statusCode: 409, data: { code: "quote_stale" } });
      expect(await count("orders")).toBe(1);
      expect(await count("wallet_ledger_entries", "type = 'order_debit'")).toBe(1);
      const [wallet] = await fx.q("SELECT posted_balance_toman, held_total_toman FROM wallet_accounts WHERE user_id = $1", [userId]);
      expect(wallet).toEqual({ posted_balance_toman: "50000", held_total_toman: "0" });
    });

    it("two shoppers racing for a code capped at one use: one consumes it, the other goes stale without the discount", async () => {
      const { code, id } = await discountFactory().discount({ maxRedemptions: 1 });
      const other = await fx.user();
      await fund(5_000_000, other);
      const otherAddress = (await addressesFactory().address({ userId: other, isDefault: true })).id;
      const overrides = { discountCode: code };
      const mine = (await quote(overrides)).token!;
      const theirs = (await quote({ ...overrides, addressId: otherAddress }, other)).token!;
      const results = await Promise.allSettled([place(mine, overrides), place(theirs, { ...overrides, addressId: otherAddress }, other)]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const loser = results.find((r): r is PromiseRejectedResult => r.status === "rejected")!;
      expect(loser.reason).toMatchObject({ statusCode: 409, data: { code: "quote_stale" } });
      expect(loser.reason.data.current.discountError).toEqual({ code: "discount_used_up" });
      expect(await count("discount_reservations", "status = 'consumed'")).toBe(1);
      expect((await fx.q("SELECT used_count FROM discount_codes WHERE id = $1", [id]))[0].used_count).toBe(1);
      expect(await count("orders")).toBe(1);
    });

    it("parallel placements of the same shopper never pass the open-order or hourly limits together", async () => {
      const orders = orderFactory();
      for (let n = 0; n < 9; n += 1) await orders.order({ userId, state: "paid", createdAt: new Date(NOW.getTime() - 60_000) });
      const tokens3 = [(await quote()).token!, (await quote()).token!, (await quote()).token!];
      const results = await Promise.allSettled(tokens3.map((token) => place(token)));
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(await count("orders")).toBe(10);
    });
  });

  describe("gateway limits on order placement", () => {
    const CALLBACK = "https://shop.test/api/v1/payments/callback/mock";

    it("settles a fully wallet-funded order below 1,000 Toman without a gateway", async () => {
      await setSettings(0, 1, null);
      await fx.q("UPDATE perfume_size_prices SET price_toman = 600 WHERE perfume_id = $1", [perfumeId]);
      await fx.q("UPDATE wallet_accounts SET posted_balance_toman = 600 WHERE user_id = $1", [userId]);
      const single = { lines: [{ perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 600 }] };
      const result = await quoteAndPlace(single);
      expect(result.order.status).toBe("paid");
      expect(await count("payment_intents")).toBe(0);
      const [wallet] = await fx.q("SELECT posted_balance_toman, held_total_toman FROM wallet_accounts WHERE user_id = $1", [userId]);
      expect(wallet).toEqual({ posted_balance_toman: "0", held_total_toman: "0" });
    });

    it("holds 9,000, leaves 950 available and requests 1,000 for a 10,000 order with 9,950 available", async () => {
      await setSettings(0, 1, null);
      await fx.q("UPDATE perfume_size_prices SET price_toman = 10_000 WHERE perfume_id = $1", [perfumeId]);
      await fx.q("UPDATE wallet_accounts SET posted_balance_toman = 9_950 WHERE user_id = $1", [userId]);
      const gateway = createMockGatewayState();
      const provider = createMockPaymentProvider(gateway);
      const single = { lines: [{ perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 10_000 }] };
      const q = await quote(single);
      expect(q).toMatchObject({ payableTotalToman: 10_000, walletContributionToman: 9_000, gatewayAmountToman: 1_000 });

      const placed = await placeOrder(
        { db: fx.db, userId, now: () => NOW, newToken, payment: () => ({ provider, callbackUrl: CALLBACK, now: () => NOW }) },
        { ...request(single), token: q.token! },
      );
      expect(placed.order.status).toBe("pending_payment");
      expect(placed.order.redirectUrl).toBeTruthy();

      const [wallet] = await fx.q("SELECT posted_balance_toman, held_total_toman FROM wallet_accounts WHERE user_id = $1", [userId]);
      expect(wallet).toEqual({ posted_balance_toman: "9950", held_total_toman: "9000" });
      const [intent] = await fx.q("SELECT amount_toman FROM payment_intents WHERE order_id = $1", [placed.order.orderId]);
      expect(intent.amount_toman).toBe("1000");
    });

    it("enforces a simulated provider's lowered ceiling even on a stale quote, creating no order, hold, reservation or redirect", async () => {
      await setSettings(0, 1, null);
      await fx.q("UPDATE perfume_size_prices SET price_toman = 80_000 WHERE perfume_id = $1", [perfumeId]);
      await fx.q("UPDATE wallet_accounts SET posted_balance_toman = 20_000 WHERE user_id = $1", [userId]);
      const { code } = await discountFactory().discount({ percentage: 10, maxRedemptions: 1 });
      const single = { lines: [{ perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 80_000 }], discountCode: code };

      // Quoted under default cap: 80,000 - 8,000 discount = 72,000 total; 20,000 wallet + 52,000 bank
      const q = await quote(single);
      expect(q).toMatchObject({ payableTotalToman: 72_000, walletContributionToman: 20_000, gatewayAmountToman: 52_000 });

      // Now the active simulated provider has a lowered 50,000 ceiling -> 52,000 exceeds it
      const gateway = createMockGatewayState();
      const loweredProvider = createMockPaymentProvider(gateway, undefined, { maxToman: 50_000 });
      const err = await failure(
        placeOrder(
          { db: fx.db, userId, now: () => NOW, newToken, payment: () => ({ provider: loweredProvider, callbackUrl: CALLBACK, now: () => NOW }) },
          { ...request(single), token: q.token! },
        ),
      );
      expect(err).toMatchObject({
        statusCode: 422,
        data: { code: "gateway_amount_too_large", gatewayLimits: { minToman: 1_000, maxToman: 50_000 } },
      });
      expect(await count("orders")).toBe(0);
      expect(await count("wallet_holds")).toBe(0);
      expect(await count("discount_reservations")).toBe(0);
      expect(await count("payment_intents")).toBe(0);
      expect(gateway.payments.size).toBe(0);

      // Even an expired quote is rejected against the lowered ceiling before any order or fresh quote
      const expiredErr = await failure(
        placeOrder(
          { db: fx.db, userId, now: () => new Date(NOW.getTime() + 6 * 60_000), newToken, payment: () => ({ provider: loweredProvider, callbackUrl: CALLBACK, now: () => NOW }) },
          { ...request(single), token: q.token! },
        ),
      );
      expect(expiredErr).toMatchObject({
        statusCode: 422,
        data: { code: "gateway_amount_too_large", gatewayLimits: { minToman: 1_000, maxToman: 50_000 } },
      });
      expect(await count("orders")).toBe(0);

      // Adding 2,000 to wallet brings bank portion to exactly 50,000 -> accepted despite total 72,000 > 50,000
      await fx.q("UPDATE wallet_accounts SET posted_balance_toman = 22_000 WHERE user_id = $1", [userId]);
      const q2 = await quoteCheckout({ db: fx.db, userId, now: () => NOW, newToken, gatewayLimits: { minToman: 1_000, maxToman: 50_000 } }, request(single));
      expect(q2).toMatchObject({ payableTotalToman: 72_000, walletContributionToman: 22_000, gatewayAmountToman: 50_000 });
      const placed = await placeOrder(
        { db: fx.db, userId, now: () => NOW, newToken, payment: () => ({ provider: loweredProvider, callbackUrl: CALLBACK, now: () => NOW }) },
        { ...request(single), token: q2.token! },
      );
      expect(placed.order.status).toBe("pending_payment");
      expect(placed.order.redirectUrl).toBeTruthy();
      expect(gateway.payments.size).toBe(1);
    });

    it("rejects an uncovered total below 1,000 on placement before creating any order, hold, reservation or redirect", async () => {
      await setSettings(0, 1, null);
      await fx.q("UPDATE perfume_size_prices SET price_toman = 2_000 WHERE perfume_id = $1", [perfumeId]);
      await fx.q("UPDATE wallet_accounts SET posted_balance_toman = 0 WHERE user_id = $1", [userId]);
      const { code } = await discountFactory().discount({ percentage: 10, maxRedemptions: 1 });
      const single = { lines: [{ perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 2_000 }], discountCode: code };
      const q = await quote(single);

      // Price drops to 999 after quote -> total 900 uncovered
      await fx.q("UPDATE perfume_size_prices SET price_toman = 999 WHERE perfume_id = $1", [perfumeId]);
      const gateway = createMockGatewayState();
      const provider = createMockPaymentProvider(gateway);
      const err = await failure(
        placeOrder(
          { db: fx.db, userId, now: () => NOW, newToken, payment: () => ({ provider, callbackUrl: CALLBACK, now: () => NOW }) },
          { ...request(single), token: q.token! },
        ),
      );
      expect(err).toMatchObject({
        statusCode: 422,
        data: { code: "order_amount_too_small", gatewayLimits: { minToman: 1_000, maxToman: 100_000_000 } },
      });
      expect(await count("orders")).toBe(0);
      expect(await count("wallet_holds")).toBe(0);
      expect(await count("discount_reservations")).toBe(0);
      expect(await count("payment_intents")).toBe(0);
      expect(gateway.payments.size).toBe(0);
    });
  });
});
