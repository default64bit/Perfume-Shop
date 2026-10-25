import { z } from "zod";

/** The public checkout settings (checkout spec "Public checkout settings"): nulls when unset, never zeros. */
export const checkoutSettingsSchema = z.object({
  checkoutAvailable: z.boolean(),
  deliveryFeeToman: z.number().int().nonnegative().nullable(),
  freeDeliveryThresholdToman: z.number().int().positive().nullable(),
  giftWrapFeeToman: z.number().int().positive().nullable(),
});
export type CheckoutSettings = z.infer<typeof checkoutSettingsSchema>;
