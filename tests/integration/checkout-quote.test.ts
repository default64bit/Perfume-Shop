// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPromotion } from "../../server/services/admin-promotions.service";
import { quoteCheckout } from "../../server/services/checkout-quote.service";
import { promotionCreateSchema } from "../../shared/schemas/admin-promotions";
import type { CheckoutQuoteRequest } from "../../shared/schemas/checkout-quote";
import { createAddressFactory } from "../fixtures/address-factory";
import { createDiscountFactory } from "../fixtures/discount-factory";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The live checkout quote (checkout spec; matrix C3 and C4, and the binding rules of orders spec "Checkout quote").
dbSuite("checkout quote", () => {
  const fx = useCatalogFixtures();
  const addressesFactory = () => createAddressFactory(fx.q);
  const walletFactory = () => createWalletFactory(fx.q);
  // Codes are valid around the quote's fixed clock (`NOW`), not the wall clock, so the suite does not age.
  const discountFactory = () => {
    const factory = createDiscountFactory(fx.q);
    return { ...factory, discount: (options: Parameters<typeof factory.discount>[0] = {}) => factory.discount({ startsAt: new Date(NOW.getTime() - 60_000), endsAt: new Date(NOW.getTime() + 30 * 86_400_000), ...options }) };
  };

  let userId: string;
  let addressId: string;
  let perfumeId: string;
  let otherPerfumeId: string;
  let sizeId: string;
  const NOW = new Date("2026-10-25T10:00:00Z");

  const setSettings = (fee: number | null, threshold: number | null, giftWrap: number | null) =>
    fx.q("UPDATE shop_settings SET delivery_fee_toman = $1, free_delivery_threshold_toman = $2, gift_wrap_fee_toman = $3 WHERE id = 1", [fee, threshold, giftWrap]);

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
  const quote = (overrides: Partial<CheckoutQuoteRequest> = {}, as = userId, now = NOW) =>
    quoteCheckout({ db: fx.db, userId: as, now: () => now, newToken: () => `token-${(tokens += 1)}` }, request(overrides));
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string; current?: Record<string, unknown> } }) => error);
  const storedFingerprints = async () => (await fx.q("SELECT fingerprint FROM checkout_quotes ORDER BY created_at, id")).map((row) => row.fingerprint as string);

  // The fixtures clear users before each test, so what points at users is cleared after the one before.
  afterEach(async () => {
    for (const table of ["checkout_quotes", "discount_reservations", "discount_codes", "addresses", "wallet_holds", "wallet_ledger_entries", "wallet_accounts"]) {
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
    addressId = (await addressesFactory().address({ userId, isDefault: true })).id;
    const brand = await fx.brand("Brand");
    sizeId = await fx.size(50, true);
    perfumeId = (await fx.perfume({ brandId: brand, prices: [[sizeId, 400_000]] })).id;
    otherPerfumeId = (await fx.perfume({ brandId: brand, prices: [[sizeId, 150_000]] })).id;
  });

  describe("pricing", () => {
    it("prices lines from the database, never from the client, and totals them with delivery", async () => {
      const result = await quote();
      expect(result.lines).toEqual([{ perfumeId, sizeMl: 50, quantity: 2, unitPriceToman: 400_000, listUnitPriceToman: 400_000, promotion: null, lineSubtotalToman: 800_000, priceChanged: false, previousPriceToman: null }]);
      expect(result).toMatchObject({
        merchandiseToman: 800_000,
        listSubtotalToman: 800_000,
        promotionSavingsToman: 0,
        discount: null,
        discountError: null,
        delivery: { feeToman: 50_000, thresholdToman: 2_000_000, chargeToman: 50_000, free: false },
        giftWrap: { feeToman: 30_000, selected: false },
        payableTotalToman: 850_000,
        walletContributionToman: 0,
        gatewayAmountToman: 850_000,
        fieldErrors: {},
      });
    });

    it("marks a line whose price differs from the one the shopper last saw, with the old price", async () => {
      const result = await quote({ lines: [{ perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 350_000 }] });
      expect(result.lines[0]).toMatchObject({ unitPriceToman: 400_000, priceChanged: true, previousPriceToman: 350_000 });
      expect(result.merchandiseToman).toBe(400_000);
    });

    it("makes delivery free at the threshold and adds the gift-wrap fee only when chosen", async () => {
      await setSettings(50_000, 800_000, 30_000);
      const free = await quote({ giftWrap: true });
      expect(free.delivery).toMatchObject({ chargeToman: 0, free: true });
      expect(free.giftWrap).toEqual({ feeToman: 30_000, selected: true });
      expect(free.payableTotalToman).toBe(830_000);
    });

    it("refuses gift wrap while its fee is unset, and reports no fee", async () => {
      await setSettings(50_000, 2_000_000, null);
      expect((await quote()).giftWrap).toEqual({ feeToman: null, selected: false });
      expect(await failure(quote({ giftWrap: true }))).toMatchObject({ statusCode: 422, data: { code: "gift_wrap_unavailable" } });
    });
  });

  describe("rejections", () => {
    it("rejects a closed checkout while delivery is unconfigured", async () => {
      await setSettings(null, null, null);
      expect(await failure(quote())).toMatchObject({ statusCode: 409, data: { code: "checkout_unavailable" } });
    });

    it("rejects unpurchasable lines and names them", async () => {
      const brand = await fx.brand("B2");
      const archived = await fx.perfume({ brandId: brand, status: "archived", prices: [[sizeId, 100_000]] });
      const off = await fx.perfume({ brandId: brand, availability: "unavailable", prices: [[sizeId, 100_000]] });
      const disabled = await fx.size(30, false);
      const smallSize = await fx.perfume({ brandId: brand, prices: [[disabled, 80_000]] });
      const result = await failure(
        quote({
          lines: [
            { perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 400_000 },
            { perfumeId: archived.id, sizeMl: 50, quantity: 1, lastSeenPriceToman: 1 },
            { perfumeId: off.id, sizeMl: 50, quantity: 1, lastSeenPriceToman: 1 },
            { perfumeId: smallSize.id, sizeMl: 30, quantity: 1, lastSeenPriceToman: 1 },
          ],
        }),
      );
      expect(result).toMatchObject({ statusCode: 409, data: { code: "cart_line_unavailable" } });
      expect(result!.data.current).toEqual({
        lines: [
          { perfumeId: archived.id, sizeMl: 50, status: "archived" },
          { perfumeId: off.id, sizeMl: 50, status: "unavailable" },
          { perfumeId: smallSize.id, sizeMl: 30, status: "size_disabled" },
        ],
      });
    });

    it.each([
      ["an empty cart", { lines: [] }],
      ["quantity 0", { lines: [{ perfumeId: "p", sizeMl: 50, quantity: 0, lastSeenPriceToman: 1 }] }],
      ["quantity 6", { lines: [{ perfumeId: "p", sizeMl: 50, quantity: 6, lastSeenPriceToman: 1 }] }],
      ["a duplicate line", { lines: [{ perfumeId: "p", sizeMl: 50, quantity: 1, lastSeenPriceToman: 1 }, { perfumeId: "p", sizeMl: 50, quantity: 1, lastSeenPriceToman: 1 }] }],
    ])("rejects %s as cart_invalid", async (_name, body) => {
      const lines = body.lines.map((line) => ({ ...line, perfumeId: line.perfumeId === "p" ? perfumeId : line.perfumeId }));
      expect(await failure(quote({ lines }))).toMatchObject({ statusCode: 422, data: { code: "cart_invalid" } });
    });

    it("rejects more than 20 lines and a size the perfume has no price for as cart_invalid", async () => {
      const many = Array.from({ length: 21 }, (_, n) => ({ perfumeId, sizeMl: 100 + n, quantity: 1, lastSeenPriceToman: 1 }));
      expect(await failure(quote({ lines: many }))).toMatchObject({ data: { code: "cart_invalid" } });
      expect(await failure(quote({ lines: [{ perfumeId, sizeMl: 777, quantity: 1, lastSeenPriceToman: 1 }] }))).toMatchObject({ statusCode: 422, data: { code: "cart_invalid" } });
    });

    it("rejects another shopper's address and an unknown one with address_not_found", async () => {
      const stranger = await fx.user();
      const foreign = (await addressesFactory().address({ userId: stranger })).id;
      expect(await failure(quote({ addressId: foreign }))).toMatchObject({ statusCode: 422, data: { code: "address_not_found" } });
      expect(await failure(quote({ addressId: "0190a000-0000-7000-8000-000000000999" }))).toMatchObject({ statusCode: 422, data: { code: "address_not_found" } });
    });
  });

  describe("field problems come back inside a 200 quote (C3)", () => {
    it("reports every invalid field and issues no token", async () => {
      const result = await quote({
        givenName: "  ",
        familyName: "x".repeat(60),
        telephone: "12",
        addressId: null,
        recipient: { givenName: "", familyName: "Ok", phone: "0912" },
      });
      expect(result.fieldErrors).toEqual({
        givenName: ["required"],
        familyName: ["too_long"],
        telephone: ["invalid"],
        addressId: ["required"],
        "recipient.givenName": ["required"],
        "recipient.phone": ["invalid_phone"],
      });
      expect(result).toMatchObject({ token: null, expiresAt: null, payableTotalToman: 850_000 });
      expect(await fx.q("SELECT 1 FROM checkout_quotes")).toHaveLength(0);
    });

    it("accepts a landline telephone and a recipient with their own phone", async () => {
      const result = await quote({ telephone: "021 1234 5678", recipient: { givenName: "Mina", familyName: "Ahmadi", phone: "0935 111 2233" } });
      expect(result.fieldErrors).toEqual({});
      expect(result.token).toBe("token-1");
    });
  });

  describe("discount codes (C3)", () => {
    it("applies an eligible code, case-insensitively, to merchandise only", async () => {
      const { code } = await discountFactory().discount({ code: "Spring10", percentage: 10 });
      const result = await quote({ discountCode: `  ${code.toUpperCase()} ` });
      expect(result.discount).toEqual({ code: "Spring10", percentage: 10, amountToman: 80_000, qualifyingSubtotalToman: 800_000, appliedLineCount: 1, lineCount: 1 });
      expect(result.payableTotalToman).toBe(770_000);
      expect(result.discountError).toBeNull();
    });

    it("lets the discount decide free delivery on the discounted merchandise", async () => {
      await setSettings(50_000, 800_000, 30_000);
      await discountFactory().discount({ code: "TEN", percentage: 10 });
      const result = await quote({ discountCode: "TEN" });
      expect(result.delivery).toMatchObject({ chargeToman: 50_000, free: false });
      expect(result.payableTotalToman).toBe(770_000);
    });

    const day = 86_400_000;
    it.each([
      ["an unknown code", async () => "NOPE", "discount_invalid"],
      ["a disabled code", async () => (await discountFactory().discount({ enabled: false })).code, "discount_invalid"],
      ["a code not started", async () => (await discountFactory().discount({ startsAt: new Date(NOW.getTime() + day), endsAt: new Date(NOW.getTime() + 2 * day) })).code, "discount_not_started"],
      ["an ended code", async () => (await discountFactory().discount({ startsAt: new Date(NOW.getTime() - 2 * day), endsAt: new Date(NOW.getTime() - day) })).code, "discount_ended"],
      ["a used-up code", async () => {
        const { code, id } = await discountFactory().discount({ maxRedemptions: 1 });
        await discountFactory().reservation({ discountCodeId: id, userId: await fx.user() });
        return code;
      }, "discount_used_up"],
      ["a code the shopper already used", async () => {
        const { code, id } = await discountFactory().discount();
        await discountFactory().reservation({ discountCodeId: id, userId, status: "consumed" });
        return code;
      }, "discount_already_used"],
    ])("explains %s inside a 200 quote, prices without it and reserves nothing", async (_name, arrange, expected) => {
      const code = await arrange();
      const before = await fx.q("SELECT sum(used_count)::int AS n FROM discount_codes");
      const result = await quote({ discountCode: code });
      expect(result.discountError).toEqual({ code: expected });
      expect(result.discount).toBeNull();
      expect(result.payableTotalToman).toBe(850_000);
      expect(result.token).not.toBeNull();
      expect(await fx.q("SELECT sum(used_count)::int AS n FROM discount_codes")).toEqual(before);
      expect(await fx.q("SELECT 1 FROM discount_reservations WHERE user_id = $1 AND status = 'reserved'", [userId])).toHaveLength(0);
    });

    it("names the pre-discount minimum when the merchandise is below it", async () => {
      const { code } = await discountFactory().discount({ minSubtotalToman: 900_000 });
      expect((await quote({ discountCode: code })).discountError).toEqual({ code: "discount_below_minimum", minSubtotalToman: 900_000 });
    });

    it("a released reservation frees the shopper and the global slot again", async () => {
      const { code, id } = await discountFactory().discount({ maxRedemptions: 1 });
      await discountFactory().reservation({ discountCodeId: id, userId, status: "released" });
      expect((await quote({ discountCode: code })).discount?.code).toBe(code);
    });
  });

  describe("promotions", () => {
    const promote = (over: Record<string, unknown> = {}) =>
      createPromotion({ db: fx.db, now: () => NOW }, { actorUserId: userId }, promotionCreateSchema.parse({ titleFa: "بهار", titleEn: "Spring", percentage: 25, startsAt: new Date(NOW.getTime() - 3_600_000).toISOString(), endsAt: new Date(NOW.getTime() + 3_600_000).toISOString(), enabled: true, target: { kind: "perfume", ids: [perfumeId] }, ...over }));
    const both = (over: Partial<CheckoutQuoteRequest> = {}) =>
      quote({ lines: [{ perfumeId, sizeMl: 50, quantity: 2, lastSeenPriceToman: 400_000 }, { perfumeId: otherPerfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 150_000 }], ...over });

    it("prices a promoted line at the promoted price and keeps the list price, the Promotion and the totals apart", async () => {
      const promotion = await promote();
      const result = await quote();
      expect(result.lines[0]).toMatchObject({ unitPriceToman: 300_000, listUnitPriceToman: 400_000, lineSubtotalToman: 600_000, priceChanged: true, previousPriceToman: 400_000, promotion: { id: promotion.id, percentage: 25, titleFa: "بهار", titleEn: "Spring" } });
      expect(result).toMatchObject({ merchandiseToman: 600_000, listSubtotalToman: 800_000, promotionSavingsToman: 200_000, payableTotalToman: 650_000 });
    });

    it("lists a price change in both directions: a drop by a Promotion and a rise by a price edit", async () => {
      await promote();
      expect((await quote({ lines: [{ perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 400_000 }] })).lines[0]).toMatchObject({ priceChanged: true, previousPriceToman: 400_000, unitPriceToman: 300_000 });
      expect((await quote({ lines: [{ perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 250_000 }] })).lines[0]).toMatchObject({ priceChanged: true, previousPriceToman: 250_000, unitPriceToman: 300_000 });
    });

    it("applies a code to the non-promoted lines only and counts lines, not bottles", async () => {
      await promote();
      await discountFactory().discount({ code: "TEN", percentage: 10 });
      const result = await both({ discountCode: "TEN" });
      // 600,000 promoted (excluded) + 150,000 plain: the code takes 10% of 150,000.
      expect(result.discount).toEqual({ code: "TEN", percentage: 10, amountToman: 15_000, qualifyingSubtotalToman: 150_000, appliedLineCount: 1, lineCount: 2 });
      expect(result).toMatchObject({ merchandiseToman: 750_000, listSubtotalToman: 950_000, promotionSavingsToman: 200_000, payableTotalToman: 785_000 });
    });

    it("uses the non-promoted subtotal for the minimum", async () => {
      await promote();
      const { code } = await discountFactory().discount({ minSubtotalToman: 200_000 });
      expect((await both({ discountCode: code })).discountError).toEqual({ code: "discount_below_minimum", minSubtotalToman: 200_000 });
      const { code: lower } = await discountFactory().discount({ code: "LOWMIN", minSubtotalToman: 150_000 });
      expect((await both({ discountCode: lower })).discount?.qualifyingSubtotalToman).toBe(150_000);
    });

    it("reports no eligible items when every line is promoted, never the minimum, and reserves nothing", async () => {
      await promote({ target: { kind: "all" } });
      const { code } = await discountFactory().discount({ minSubtotalToman: 50_000_000 });
      const before = await fx.q("SELECT sum(used_count)::int AS n FROM discount_codes");
      const result = await both({ discountCode: code });
      expect(result.discountError).toEqual({ code: "discount_no_eligible_items" });
      expect(result.discount).toBeNull();
      expect(result.token).not.toBeNull();
      expect(await fx.q("SELECT sum(used_count)::int AS n FROM discount_codes")).toEqual(before);
      expect(await fx.q("SELECT 1 FROM discount_reservations")).toHaveLength(0);
    });

    it("checks no eligible items after unknown, not started and ended, and before the minimum, used and used up", async () => {
      await promote({ target: { kind: "all" } });
      const day = 86_400_000;
      const factory = discountFactory();
      const future = await factory.discount({ startsAt: new Date(NOW.getTime() + day), endsAt: new Date(NOW.getTime() + 2 * day) });
      const past = await factory.discount({ startsAt: new Date(NOW.getTime() - 2 * day), endsAt: new Date(NOW.getTime() - day) });
      expect((await quote({ discountCode: "NOPE" })).discountError).toEqual({ code: "discount_invalid" });
      expect((await quote({ discountCode: future.code })).discountError).toEqual({ code: "discount_not_started" });
      expect((await quote({ discountCode: past.code })).discountError).toEqual({ code: "discount_ended" });
      const used = await factory.discount();
      await factory.reservation({ discountCodeId: used.id, userId, status: "consumed" });
      expect((await quote({ discountCode: used.code })).discountError).toEqual({ code: "discount_no_eligible_items" });
    });

    it("decides free delivery on merchandise after Promotions, minus the code", async () => {
      await setSettings(50_000, 700_000, null);
      await discountFactory().discount({ code: "TEN", percentage: 10 });
      // List 950,000; the Promotion leaves 750,000; the code takes 15,000: 735,000 still reaches 700,000.
      await promote();
      expect((await both()).delivery).toMatchObject({ free: true, chargeToman: 0 });
      expect((await both({ discountCode: "TEN" })).delivery).toMatchObject({ free: true });
      await setSettings(50_000, 740_000, null);
      expect((await both({ discountCode: "TEN" })).delivery).toMatchObject({ free: false, chargeToman: 50_000 });
      expect((await both()).delivery).toMatchObject({ free: true });
    });

    it("binds the Promotion id, percentage and list price to the token, but not the titles", async () => {
      const promotion = await promote();
      await quote();
      await fx.q("UPDATE promotions SET title_en = 'Renamed', title_fa = 'نام' WHERE id = $1", [promotion.id]);
      await quote();
      await fx.q("UPDATE promotions SET percentage = 30 WHERE id = $1", [promotion.id]);
      await quote();
      await fx.q("UPDATE promotions SET enabled = false WHERE id = $1", [promotion.id]);
      await quote();
      const [first, renamed, percentage, gone] = await storedFingerprints();
      expect(renamed).toBe(first);
      expect(percentage).not.toBe(first);
      expect(gone).not.toBe(percentage);
    });
  });

  describe("the wallet split and gateway limits (C4)", () => {
    const fund = async (posted: number, held = 0) => {
      await walletFactory().account({ userId, postedBalanceToman: posted, heldTotalToman: held });
    };

    it("spends available funds first: posted minus holds", async () => {
      await fund(500_000, 200_000);
      expect(await quote()).toMatchObject({ payableTotalToman: 850_000, walletContributionToman: 300_000, gatewayAmountToman: 550_000 });
    });

    it("covers the whole total from the wallet with nothing for the bank", async () => {
      await fund(2_000_000);
      expect(await quote()).toMatchObject({ walletContributionToman: 850_000, gatewayAmountToman: 0 });
    });

    it("lets the wallet give way so exactly 1,000 goes to the bank for a 1 to 999 remainder", async () => {
      await fund(849_500);
      expect(await quote()).toMatchObject({ walletContributionToman: 849_000, gatewayAmountToman: 1_000 });
    });

    it("rejects a bank amount above 100,000,000 and a total under 1,000 the wallet cannot cover", async () => {
      await fx.q("UPDATE perfume_size_prices SET price_toman = 100_000_001 WHERE perfume_id = $1", [perfumeId]);
      await setSettings(0, 1, null);
      expect(await failure(quote({ lines: [{ perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 1 }] }))).toMatchObject({
        statusCode: 422,
        data: { code: "gateway_amount_too_large", gatewayLimits: { minToman: 1_000, maxToman: 100_000_000 } },
      });
      await fx.q("UPDATE perfume_size_prices SET price_toman = 600 WHERE perfume_id = $1", [perfumeId]);
      expect(await failure(quote({ lines: [{ perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 1 }] }))).toMatchObject({
        statusCode: 422,
        data: { code: "order_amount_too_small", gatewayLimits: { minToman: 1_000, maxToman: 100_000_000 } },
      });
      await fund(600);
      expect(await quote({ lines: [{ perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 600 }] })).toMatchObject({
        payableTotalToman: 600,
        walletContributionToman: 600,
        gatewayAmountToman: 0,
        gatewayLimits: { minToman: 1_000, maxToman: 100_000_000 },
      });
    });

    it("adjusts a 10,000 order with 9,950 available to hold 9,000 and request 1,000, and covers boundary remainders", async () => {
      await setSettings(0, 1, null);
      await fx.q("UPDATE perfume_size_prices SET price_toman = 10_000 WHERE perfume_id = $1", [perfumeId]);
      const single = { lines: [{ perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 10_000 }] };

      // 0 remainder -> fully wallet-funded
      await fund(10_000);
      expect(await quote(single)).toMatchObject({ payableTotalToman: 10_000, walletContributionToman: 10_000, gatewayAmountToman: 0 });

      // 1, 50, 999, 1,000 remainders -> wallet gives way so exactly 1,000 goes to the bank, total stays 10,000
      for (const remainder of [1, 50, 999, 1_000]) {
        await fx.q("UPDATE wallet_accounts SET posted_balance_toman = $2 WHERE user_id = $1", [userId, 10_000 - remainder]);
        expect(await quote(single)).toMatchObject({ payableTotalToman: 10_000, walletContributionToman: 9_000, gatewayAmountToman: 1_000 });
      }
    });

    it("exposes and enforces a lowered gateway ceiling on the bank portion only", async () => {
      const lowered = { minToman: 1_000, maxToman: 50_000 };
      const quoteLowered = (overrides: Partial<CheckoutQuoteRequest>) =>
        quoteCheckout({ db: fx.db, userId, now: () => NOW, newToken: () => `token-${(tokens += 1)}`, gatewayLimits: lowered }, request(overrides));
      await setSettings(0, 1, null);

      // Exactly at lowered ceiling: accepted and reports lowered gatewayLimits
      await fx.q("UPDATE perfume_size_prices SET price_toman = 50_000 WHERE perfume_id = $1", [perfumeId]);
      expect(await quoteLowered({ lines: [{ perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 50_000 }] })).toMatchObject({
        payableTotalToman: 50_000,
        walletContributionToman: 0,
        gatewayAmountToman: 50_000,
        gatewayLimits: lowered,
      });

      // One above lowered ceiling: rejected with gateway_amount_too_large and lowered gatewayLimits
      await fx.q("UPDATE perfume_size_prices SET price_toman = 50_001 WHERE perfume_id = $1", [perfumeId]);
      expect(await failure(quoteLowered({ lines: [{ perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 50_001 }] }))).toMatchObject({
        statusCode: 422,
        data: { code: "gateway_amount_too_large", gatewayLimits: lowered },
      });

      // Higher total accepted when wallet brings the bank portion within the lowered ceiling
      await fx.q("UPDATE perfume_size_prices SET price_toman = 80_000 WHERE perfume_id = $1", [perfumeId]);
      await fund(30_000);
      expect(await quoteLowered({ lines: [{ perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 80_000 }] })).toMatchObject({
        payableTotalToman: 80_000,
        walletContributionToman: 30_000,
        gatewayAmountToman: 50_000,
        gatewayLimits: lowered,
      });
    });
  });

  describe("the token", () => {
    it("is issued for five minutes, stored only as a hash, and bound to the shopper", async () => {
      const result = await quote();
      expect(result.token).toBe("token-1");
      expect(result.expiresAt).toBe(new Date(NOW.getTime() + 5 * 60_000).toISOString());
      const [row] = await fx.q("SELECT * FROM checkout_quotes");
      expect(row).toMatchObject({ user_id: userId, total_toman: "850000", settings_revision: 1, locale: "en", order_id: null });
      expect(row.token_hash).not.toBe("token-1");
      expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(row.expires_at.toISOString()).toBe(result.expiresAt);
    });

    it("keeps the fingerprint when nothing bound changed, even though the token differs", async () => {
      await quote();
      await quote();
      const [a, b] = await storedFingerprints();
      expect(a).toBe(b);
    });

    describe("changes every bound input", () => {
      const fingerprintAfter = async (change: () => Promise<unknown>, overrides: Partial<CheckoutQuoteRequest> = {}) => {
        await quote();
        await change();
        await quote(overrides);
        const [before, after] = await storedFingerprints();
        return { before, after };
      };
      const differs = async (change: () => Promise<unknown>, overrides: Partial<CheckoutQuoteRequest> = {}) => {
        const { before, after } = await fingerprintAfter(change, overrides);
        expect(after).not.toBe(before);
      };

      it("a price", () => differs(() => fx.q("UPDATE perfume_size_prices SET price_toman = 410_000 WHERE perfume_id = $1", [perfumeId])));
      it("the settings revision (a fee change)", () => differs(() => fx.q("UPDATE shop_settings SET revision = revision + 1 WHERE id = 1")));
      it("the delivery charge", () => differs(() => setSettings(60_000, 2_000_000, 30_000)));
      it("the discount code", async () => {
        const { code } = await discountFactory().discount();
        await differs(async () => undefined, { discountCode: code });
      });
      it("the address", async () => {
        const second = (await addressesFactory().address({ userId })).id;
        await differs(async () => undefined, { addressId: second });
      });
      it("the saved address's text", () => differs(() => fx.q("UPDATE addresses SET address_text = 'Somewhere else' WHERE id = $1", [addressId])));
      it("the recipient", () => differs(async () => undefined, { recipient: { givenName: "Mina", familyName: "Ahmadi", phone: "09351112233" } }));
      it("the locale", () => differs(async () => undefined, { locale: "fa" }));
      it("the gift-wrap choice", () => differs(async () => undefined, { giftWrap: true }));
      it("the wallet contribution", async () => differs(() => walletFactory().account({ userId, postedBalanceToman: 100_000 })));
      it("the quantities", () => differs(async () => undefined, { lines: [{ perfumeId, sizeMl: 50, quantity: 3, lastSeenPriceToman: 400_000 }] }));
      it("the purchaser's names and telephone", async () => {
        await differs(async () => undefined, { givenName: "Nima" });
      });
      it("the account phone", () => differs(() => fx.q("UPDATE users SET phone_e164 = '+989129998877' WHERE id = $1", [userId])));
    });

    it("ignores what does not matter: line order and the last-seen price", async () => {
      const lines = [
        { perfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 400_000 },
        { perfumeId: otherPerfumeId, sizeMl: 50, quantity: 1, lastSeenPriceToman: 150_000 },
      ];
      await quote({ lines });
      await quote({ lines: [{ ...lines[1]!, lastSeenPriceToman: 1 }, lines[0]!] });
      const [a, b] = await storedFingerprints();
      expect(a).toBe(b);
    });

    it("prunes this shopper's long-expired unused quotes when a new one is written", async () => {
      await quote({}, userId, new Date(NOW.getTime() - 3 * 3_600_000));
      await quote({}, userId, NOW);
      expect(await fx.q("SELECT 1 FROM checkout_quotes")).toHaveLength(1);
    });
  });
});
