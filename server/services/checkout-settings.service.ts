import type { Db } from "../database/types";
import { checkoutSettingsSchema, type CheckoutSettings } from "../../shared/schemas/checkout-settings";
import { deliveryConfigured } from "../../shared/utils/shop-settings";
import * as repository from "../repositories/checkout-settings.repository";

/** What the cart page and the header dropdown read: closed checkout and the amounts behind the hints. */
export async function getCheckoutSettings({ db }: { db: Db }): Promise<CheckoutSettings> {
  const row = await repository.readPublicSettings(db);
  return checkoutSettingsSchema.parse({ checkoutAvailable: deliveryConfigured(row), ...row });
}
