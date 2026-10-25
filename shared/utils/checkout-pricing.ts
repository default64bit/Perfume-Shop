/** The bank's amount limits for one order payment (checkout spec "Gateway limits on the split"; the Zarinpal adapter's range). */
export const GATEWAY_LIMITS = { minToman: 1_000, maxToman: 100_000_000 } as const;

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
 * a bank remainder of 1 to 999 Toman makes the wallet give way so exactly 1,000 goes to the bank; a
 * total under 1,000 that the wallet cannot cover, or a bank amount above 100,000,000, is refused.
 */
export function priceOrder(input: PricingInput): PricingResult {
  const afterDiscount = input.merchandiseToman - input.discountToman;
  const freeDelivery = afterDiscount >= input.freeDeliveryThresholdToman;
  const deliveryChargeToman = freeDelivery ? 0 : input.deliveryFeeToman;
  const giftWrapToman = input.giftWrapFeeToman ?? 0;
  const payableTotalToman = afterDiscount + deliveryChargeToman + giftWrapToman;

  let walletContributionToman = Math.min(Math.max(input.availableToman, 0), payableTotalToman);
  let gatewayAmountToman = payableTotalToman - walletContributionToman;
  if (gatewayAmountToman > 0 && gatewayAmountToman < GATEWAY_LIMITS.minToman) {
    if (payableTotalToman < GATEWAY_LIMITS.minToman) return { ok: false, code: "order_amount_too_small" };
    gatewayAmountToman = GATEWAY_LIMITS.minToman;
    walletContributionToman = payableTotalToman - gatewayAmountToman;
  }
  if (gatewayAmountToman > GATEWAY_LIMITS.maxToman) return { ok: false, code: "gateway_amount_too_large" };
  return { ok: true, deliveryChargeToman, freeDelivery, giftWrapToman, payableTotalToman, walletContributionToman, gatewayAmountToman };
}
