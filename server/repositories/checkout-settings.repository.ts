import { eq } from "drizzle-orm";
import type { Executor } from "../database/types";
import { shopSettings } from "../database/schema";

export interface PublicSettingsRow {
  deliveryFeeToman: number | null;
  freeDeliveryThresholdToman: number | null;
  giftWrapFeeToman: number | null;
}

/** The three amounts the storefront may read from the singleton settings row (nothing else leaves it). */
export async function readPublicSettings(db: Executor): Promise<PublicSettingsRow> {
  const [row] = await db
    .select({
      deliveryFeeToman: shopSettings.deliveryFeeToman,
      freeDeliveryThresholdToman: shopSettings.freeDeliveryThresholdToman,
      giftWrapFeeToman: shopSettings.giftWrapFeeToman,
    })
    .from(shopSettings)
    .where(eq(shopSettings.id, 1))
    .limit(1);
  return row!;
}
