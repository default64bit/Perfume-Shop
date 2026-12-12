import { z } from "zod";

/** The most lines one quote may carry (the cart's own cap). */
export const QUOTE_MAX_LINES = 20;
/** A quote token is valid this long after it is issued (orders spec "Checkout quote is short-lived"). */
export const QUOTE_TTL_MS = 5 * 60 * 1000;
export const DISCOUNT_CODE_MAX = 64;

// Checked in this order: unknown or disabled, not started, ended, no eligible items, below the minimum, already
// used, used up. "No eligible items" is every line already being on promotion; it is never reported as "below the minimum".
export const DISCOUNT_ERROR_CODES = ["discount_invalid", "discount_not_started", "discount_ended", "discount_no_eligible_items", "discount_below_minimum", "discount_already_used", "discount_used_up"] as const;
export type DiscountErrorCode = (typeof DISCOUNT_ERROR_CODES)[number];

const text = z.string().max(400);

/**
 * `POST /api/v1/me/checkout/quote`. The shape only: whether a name is acceptable, an address is chosen
 * or a telephone parses is answered inside the 200 quote as `fieldErrors`, and the cart's own rules
 * (empty, too many lines, quantity outside 1 to 5, unknown size) are `422 cart_invalid`. Prices sent
 * here are the last price the shopper saw, used only to mark a changed line; they never price anything.
 */
export const checkoutQuoteRequestSchema = z
  .object({
    lines: z
      .array(
        z
          .object({
            perfumeId: z.string().uuid(),
            sizeMl: z.number().int(),
            quantity: z.number().int(),
            lastSeenPriceToman: z.number().int().nonnegative(),
          })
          .strict(),
      )
      .max(100),
    addressId: z.string().uuid().nullable().optional(),
    givenName: text,
    familyName: text,
    telephone: text.nullable().optional(),
    recipient: z.object({ givenName: text, familyName: text, phone: text }).strict().nullable().optional(),
    discountCode: z.string().max(200).nullable().optional(),
    giftWrap: z.boolean(),
    locale: z.enum(["fa", "en"]),
  })
  .strict();
export type CheckoutQuoteRequest = z.infer<typeof checkoutQuoteRequestSchema>;

export interface QuoteLine {
  perfumeId: string;
  sizeMl: number;
  quantity: number;
  /** The price the shopper pays for one bottle: the promoted price when a Promotion applies, else the list price. */
  unitPriceToman: number;
  /** That size's list price. Equal to `unitPriceToman` when no Promotion applies. */
  listUnitPriceToman: number;
  /** The Promotion that won this line at quote time, with both titles, or null. A discount code never applies to a promoted line. */
  promotion: { id: string; percentage: number; titleFa: string; titleEn: string } | null;
  lineSubtotalToman: number;
  priceChanged: boolean;
  /** The price the shopper last saw, set only when the line changed. */
  previousPriceToman: number | null;
}

export interface CheckoutQuote {
  lines: QuoteLine[];
  /** Merchandise after Promotions: the order's merchandise subtotal. */
  merchandiseToman: number;
  /** Merchandise at list prices, before Promotions. */
  listSubtotalToman: number;
  /** What Promotions take off: `listSubtotalToman - merchandiseToman`. Zero when nothing is promoted. */
  promotionSavingsToman: number;
  /**
   * The applied code and what it takes off, or null. It applies to the non-promoted lines only:
   * `qualifyingSubtotalToman` is their subtotal, and the counts are lines (not bottles).
   */
  discount: { code: string; percentage: number; amountToman: number; qualifyingSubtotalToman: number; appliedLineCount: number; lineCount: number } | null;
  /** Why a submitted code was not applied; the quote is then priced without it. */
  discountError: { code: DiscountErrorCode; minSubtotalToman?: number } | null;
  delivery: { feeToman: number; thresholdToman: number; chargeToman: number; free: boolean };
  /** `feeToman` is the configured fee, null while unset (the choice is then unavailable). */
  giftWrap: { feeToman: number | null; selected: boolean };
  payableTotalToman: number;
  walletContributionToman: number;
  gatewayAmountToman: number;
  /** The active gateway's inclusive bank-payment limits in integer Toman. */
  gatewayLimits: { minToman: number; maxToman: number };
  /** Null while `fieldErrors` is not empty: nothing can be confirmed yet. */
  token: string | null;
  expiresAt: string | null;
  /** Keys: `givenName`, `familyName`, `telephone`, `addressId`, `province`, `recipient.givenName`, `recipient.familyName`, `recipient.phone`. */
  fieldErrors: Record<string, string[]>;
}
