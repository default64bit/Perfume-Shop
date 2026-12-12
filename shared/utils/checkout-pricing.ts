export interface GatewayLimits {
  minToman: number;
  maxToman: number;
}

/** The default inclusive bank amount limits for one order payment (1,000–100,000,000 Toman). */
export const GATEWAY_LIMITS: Readonly<GatewayLimits> = { minToman: 1_000, maxToman: 100_000_000 };

/** `floor(merchandise * percentage / 100)` in integer Toman (discounts spec "Discount calculation"). */
export const discountAmount = (merchandiseToman: number, percentage: number): number => Math.floor((merchandiseToman * percentage) / 100);

export interface PricingInput {
  merchandiseToman: number;
  discountToman: number;
  deliveryFeeToman: number;
  freeDeliveryThresholdToman: number;
  /** The gift-wrap fee when the shopper chose gift wrap, else null. */
  giftWrapFeeToman: number | null;
  /** Available-to-spend wallet funds (posted minus holds). */
  availableToman: number;
}

export type PricingResult =
  | {
      ok: true;
      deliveryChargeToman: number;
      freeDelivery: boolean;
      giftWrapToman: number;
      payableTotalToman: number;
      walletContributionToman: number;
      gatewayAmountToman: number;
    }
  | { ok: false; code: "gateway_amount_too_large" | "order_amount_too_small" };

/**
 * The payable total and its wallet and bank split. Free delivery qualifies when merchandise after
 * discount reaches the threshold; delivery and gift wrap are never discounted. The wallet pays first;
 * a positive bank remainder below `limits.minToman` makes the wallet give way so exactly
 * `limits.minToman` goes to the bank without changing the order total; an uncovered total below
 * `limits.minToman`, or a bank amount above `limits.maxToman`, is refused.
 */
export function priceOrder(input: PricingInput, limits: Readonly<GatewayLimits> = GATEWAY_LIMITS): PricingResult {
  const afterDiscount = input.merchandiseToman - input.discountToman;
  const freeDelivery = afterDiscount >= input.freeDeliveryThresholdToman;
  const deliveryChargeToman = freeDelivery ? 0 : input.deliveryFeeToman;
  const giftWrapToman = input.giftWrapFeeToman ?? 0;
  const payableTotalToman = afterDiscount + deliveryChargeToman + giftWrapToman;

  let walletContributionToman = Math.min(Math.max(input.availableToman, 0), payableTotalToman);
  let gatewayAmountToman = payableTotalToman - walletContributionToman;
  if (gatewayAmountToman > 0 && gatewayAmountToman < limits.minToman) {
    if (payableTotalToman < limits.minToman) return { ok: false, code: "order_amount_too_small" };
    gatewayAmountToman = limits.minToman;
    walletContributionToman = payableTotalToman - gatewayAmountToman;
  }
  if (gatewayAmountToman > limits.maxToman) return { ok: false, code: "gateway_amount_too_large" };
  return { ok: true, deliveryChargeToman, freeDelivery, giftWrapToman, payableTotalToman, walletContributionToman, gatewayAmountToman };
}
