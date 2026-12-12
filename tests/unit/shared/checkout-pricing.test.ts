import { describe, expect, it } from "vitest";
import { discountAmount, priceOrder } from "~~/shared/utils/checkout-pricing";

const base = { merchandiseToman: 1_000_000, discountToman: 0, deliveryFeeToman: 50_000, freeDeliveryThresholdToman: 2_000_000, giftWrapFeeToman: null, availableToman: 0 };

describe("discount amount", () => {
  it("floors percentage of the merchandise to an integer Toman", () => {
    expect(discountAmount(1_000_000, 10)).toBe(100_000);
    expect(discountAmount(999, 10)).toBe(99);
    expect(discountAmount(15, 33)).toBe(4);
    expect(discountAmount(1, 99)).toBe(0);
  });
});

describe("order pricing", () => {
  it("charges delivery below the threshold and adds the gift-wrap fee when selected", () => {
    expect(priceOrder({ ...base, giftWrapFeeToman: 30_000 })).toMatchObject({ ok: true, deliveryChargeToman: 50_000, freeDelivery: false, giftWrapToman: 30_000, payableTotalToman: 1_080_000 });
  });
  it("makes delivery free once merchandise after discount reaches the threshold", () => {
    expect(priceOrder({ ...base, merchandiseToman: 2_000_000 })).toMatchObject({ deliveryChargeToman: 0, freeDelivery: true, payableTotalToman: 2_000_000 });
    expect(priceOrder({ ...base, merchandiseToman: 2_000_000, discountToman: 1 })).toMatchObject({ deliveryChargeToman: 50_000, freeDelivery: false, payableTotalToman: 2_049_999 });
  });
  it("applies the discount to merchandise only, never delivery or gift wrap", () => {
    expect(priceOrder({ ...base, discountToman: 100_000, giftWrapFeeToman: 30_000 })).toMatchObject({ payableTotalToman: 980_000 });
  });
  it("a delivery fee of zero is a real fee", () => {
    expect(priceOrder({ ...base, deliveryFeeToman: 0 })).toMatchObject({ deliveryChargeToman: 0, freeDelivery: false });
  });

  describe("wallet first, then the bank", () => {
    it("takes everything from the wallet when it covers the total", () => {
      expect(priceOrder({ ...base, availableToman: 5_000_000 })).toMatchObject({ walletContributionToman: 1_050_000, gatewayAmountToman: 0 });
    });
    it("splits a partial wallet and sends the rest to the bank", () => {
      expect(priceOrder({ ...base, availableToman: 300_000 })).toMatchObject({ walletContributionToman: 300_000, gatewayAmountToman: 750_000 });
      expect(priceOrder({ ...base, availableToman: 0 })).toMatchObject({ walletContributionToman: 0, gatewayAmountToman: 1_050_000 });
    });
    it("makes the wallet give way so exactly 1,000 goes to the bank for a remainder of 1 to 999", () => {
      expect(priceOrder({ ...base, availableToman: 1_050_000 - 1 })).toMatchObject({ ok: true, payableTotalToman: 1_050_000, walletContributionToman: 1_049_000, gatewayAmountToman: 1_000 });
      expect(priceOrder({ ...base, merchandiseToman: 10_000, deliveryFeeToman: 0, freeDeliveryThresholdToman: 1, availableToman: 9_950 })).toMatchObject({
        ok: true,
        payableTotalToman: 10_000,
        walletContributionToman: 9_000,
        gatewayAmountToman: 1_000,
      });
      expect(priceOrder({ ...base, availableToman: 1_050_000 - 999 })).toMatchObject({ ok: true, payableTotalToman: 1_050_000, walletContributionToman: 1_049_000, gatewayAmountToman: 1_000 });
      expect(priceOrder({ ...base, availableToman: 1_050_000 - 1_000 })).toMatchObject({ ok: true, payableTotalToman: 1_050_000, walletContributionToman: 1_049_000, gatewayAmountToman: 1_000 });
      expect(priceOrder({ ...base, availableToman: 1_050_000 - 1_001 })).toMatchObject({ ok: true, payableTotalToman: 1_050_000, walletContributionToman: 1_048_999, gatewayAmountToman: 1_001 });
    });
    it("refuses a bank remainder above 100,000,000 and accepts exactly 100,000,000", () => {
      const big = { ...base, merchandiseToman: 100_000_000, freeDeliveryThresholdToman: 1, deliveryFeeToman: 0 };
      expect(priceOrder(big)).toMatchObject({ ok: true, gatewayAmountToman: 100_000_000 });
      expect(priceOrder({ ...big, merchandiseToman: 100_000_001 })).toEqual({ ok: false, code: "gateway_amount_too_large" });
      expect(priceOrder({ ...big, merchandiseToman: 100_000_001, availableToman: 1 })).toMatchObject({ ok: true, walletContributionToman: 1, gatewayAmountToman: 100_000_000 });
    });
    it("enforces a lowered gateway ceiling on the bank portion only", () => {
      const lowered = { minToman: 1_000, maxToman: 50_000 };
      const order = { ...base, deliveryFeeToman: 0, freeDeliveryThresholdToman: 1 };
      expect(priceOrder({ ...order, merchandiseToman: 50_000, availableToman: 0 }, lowered)).toMatchObject({ ok: true, payableTotalToman: 50_000, walletContributionToman: 0, gatewayAmountToman: 50_000 });
      expect(priceOrder({ ...order, merchandiseToman: 50_001, availableToman: 0 }, lowered)).toEqual({ ok: false, code: "gateway_amount_too_large" });
      expect(priceOrder({ ...order, merchandiseToman: 80_000, availableToman: 30_000 }, lowered)).toMatchObject({ ok: true, payableTotalToman: 80_000, walletContributionToman: 30_000, gatewayAmountToman: 50_000 });
      expect(priceOrder({ ...order, merchandiseToman: 80_001, availableToman: 30_000 }, lowered)).toEqual({ ok: false, code: "gateway_amount_too_large" });
      expect(priceOrder({ ...order, merchandiseToman: 80_000, availableToman: 80_000 }, lowered)).toMatchObject({ ok: true, payableTotalToman: 80_000, walletContributionToman: 80_000, gatewayAmountToman: 0 });
    });
    it("refuses a total under 1,000 that the wallet cannot fully cover, but allows a wallet-covered one", () => {
      const tiny = { ...base, merchandiseToman: 600, deliveryFeeToman: 0, freeDeliveryThresholdToman: 1 };
      expect(priceOrder(tiny)).toEqual({ ok: false, code: "order_amount_too_small" });
      expect(priceOrder({ ...tiny, merchandiseToman: 1, availableToman: 0 })).toEqual({ ok: false, code: "order_amount_too_small" });
      expect(priceOrder({ ...tiny, merchandiseToman: 50, availableToman: 0 })).toEqual({ ok: false, code: "order_amount_too_small" });
      expect(priceOrder({ ...tiny, merchandiseToman: 999, availableToman: 0 })).toEqual({ ok: false, code: "order_amount_too_small" });
      expect(priceOrder({ ...tiny, availableToman: 599 })).toEqual({ ok: false, code: "order_amount_too_small" });
      expect(priceOrder({ ...tiny, availableToman: 600 })).toMatchObject({ ok: true, walletContributionToman: 600, gatewayAmountToman: 0, payableTotalToman: 600 });
      expect(priceOrder({ ...tiny, merchandiseToman: 999, availableToman: 999 })).toMatchObject({ ok: true, walletContributionToman: 999, gatewayAmountToman: 0, payableTotalToman: 999 });
    });
    it("accepts a total of exactly 1,000 paid at the bank", () => {
      expect(priceOrder({ ...base, merchandiseToman: 1_000, deliveryFeeToman: 0, freeDeliveryThresholdToman: 1 })).toMatchObject({ ok: true, gatewayAmountToman: 1_000, walletContributionToman: 0 });
    });
  });
});
