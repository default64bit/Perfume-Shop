import { z } from "zod";

// Shared by the shop-settings API (Zod at the boundary) and the Shop settings page
// (.specs/admin-shop-settings/spec.md, "Saving, clearing and validation").

/** Whole Toman, capped for every amount on the page. */
export const SHOP_SETTINGS_TOMAN_CAP = 100_000_000;
export const TRACKING_PREFIX_MAX = 500;

const amount = (min: number) =>
  z
    .number({ required_error: "required", invalid_type_error: "invalid" })
    .int("invalid")
    .min(min, "out_of_range")
    .max(SHOP_SETTINGS_TOMAN_CAP, "out_of_range");

/** The version of the settings row the admin loaded; a changed row answers `409 stale_settings`. */
const version = z.string({ required_error: "required", invalid_type_error: "invalid" }).datetime({ offset: true, message: "invalid" });

/** `PUT delivery`: fee and threshold are saved together and both are required, so delivery can never be cleared. */
export const deliverySaveSchema = z.object({
  deliveryFeeToman: amount(0),
  freeDeliveryThresholdToman: amount(1),
  expectedUpdatedAt: version,
});

/** `PUT gift-wrap`: a positive fee, or `null` to turn gift wrap off (the page asks first). */
export const giftWrapSaveSchema = z.object({
  giftWrapFeeToman: z.union([amount(1), z.null()], { errorMap: () => ({ message: "invalid" }) }),
  expectedUpdatedAt: version,
});

/** An absolute http(s) URL with a host and no whitespace inside; the ends are trimmed. Nothing is fetched or checked on the network. */
const trackingPrefix = z
  .union([z.string(), z.null()], { errorMap: () => ({ message: "invalid" }) })
  .transform((value) => (value === null ? "" : value.trim()))
  .superRefine((value, ctx) => {
    if (value === "") return;
    if (value.length > TRACKING_PREFIX_MAX) return ctx.addIssue({ code: z.ZodIssueCode.custom, message: "too_long" });
    // The host must start right after `//`: the URL parser would read `https:///q=` as host `q=`.
    let valid = !/\s/.test(value) && /^https?:\/\/[^/?#]/i.test(value);
    if (valid) {
      try {
        valid = new URL(value).hostname !== "";
      } catch {
        valid = false;
      }
    }
    if (!valid) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid" });
  })
  .transform((value) => (value === "" ? null : value));

/** `PUT tracking`: the Iran Post prefix, or `null` / blank to clear it (clearing needs no confirm). */
export const trackingSaveSchema = z.object({
  trackingUrlPrefix: trackingPrefix,
  expectedUpdatedAt: version,
});

export type DeliverySaveBody = z.output<typeof deliverySaveSchema>;
export type GiftWrapSaveBody = z.output<typeof giftWrapSaveSchema>;
export type TrackingSaveBody = z.output<typeof trackingSaveSchema>;

/** `GET`: the four values, the revision, the row's version and the last editor's name. */
export interface AdminShopSettings {
  deliveryFeeToman: number | null;
  freeDeliveryThresholdToman: number | null;
  giftWrapFeeToman: number | null;
  trackingUrlPrefix: string | null;
  revision: number;
  /** ISO instant; send it back as `expectedUpdatedAt`. */
  updatedAt: string;
  /** The last editor's name, or null when never edited or the admin has no name. */
  updatedByName: string | null;
  deliveryConfigured: boolean;
}

/** `GET …/status`: only what the Orders page needs to show the checkout-closed alert. */
export interface CheckoutStatus {
  deliveryConfigured: boolean;
}
