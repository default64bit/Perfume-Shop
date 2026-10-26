// @vitest-environment node
import { beforeEach, expect, it } from "vitest";
import { getCheckoutSettings } from "../../server/services/checkout-settings.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The public checkout-settings read (checkout spec "Public checkout settings").
dbSuite("public checkout settings", () => {
  const fx = useCatalogFixtures();
  const set = (fee: number | null, threshold: number | null, giftWrap: number | null) =>
    fx.q("UPDATE shop_settings SET delivery_fee_toman = $1, free_delivery_threshold_toman = $2, gift_wrap_fee_toman = $3 WHERE id = 1", [fee, threshold, giftWrap]);

  beforeEach(async () => {
    await set(null, null, null);
  });

  it("answers nulls and a closed checkout while nothing is configured, never zeros", async () => {
    expect(await getCheckoutSettings({ db: fx.db })).toEqual({ checkoutAvailable: false, deliveryFeeToman: null, freeDeliveryThresholdToman: null, giftWrapFeeToman: null });
  });

  it("opens checkout once delivery is configured; a fee of 0 counts as set", async () => {
    await set(0, 2_000_000, null);
    expect(await getCheckoutSettings({ db: fx.db })).toEqual({ checkoutAvailable: true, deliveryFeeToman: 0, freeDeliveryThresholdToman: 2_000_000, giftWrapFeeToman: null });
  });

  it("reports the gift-wrap fee when set and exposes nothing else", async () => {
    await set(50_000, 1_000_000, 30_000);
    const settings = await getCheckoutSettings({ db: fx.db });
    expect(settings).toEqual({ checkoutAvailable: true, deliveryFeeToman: 50_000, freeDeliveryThresholdToman: 1_000_000, giftWrapFeeToman: 30_000 });
  });
});
