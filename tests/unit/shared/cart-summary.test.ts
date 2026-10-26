import { describe, expect, it } from "vitest";
import { checkoutGate, freeDeliveryHint } from "~~/shared/utils/cart-summary";

describe("free-delivery hint", () => {
  it("is absent while the threshold is unset", () => {
    expect(freeDeliveryHint(500_000, null)).toBeNull();
  });
  it("says how much more is needed below the threshold", () => {
    expect(freeDeliveryHint(1_200_000, 2_000_000)).toEqual({ kind: "remaining", remainingToman: 800_000 });
    expect(freeDeliveryHint(1_999_999, 2_000_000)).toEqual({ kind: "remaining", remainingToman: 1 });
  });
  it("states the threshold when it is reached, and for an empty subtotal", () => {
    expect(freeDeliveryHint(2_000_000, 2_000_000)).toEqual({ kind: "threshold", thresholdToman: 2_000_000 });
    expect(freeDeliveryHint(3_500_000, 2_000_000)).toEqual({ kind: "threshold", thresholdToman: 2_000_000 });
    expect(freeDeliveryHint(0, 2_000_000)).toEqual({ kind: "threshold", thresholdToman: 2_000_000 });
  });
});

describe("checkout gate", () => {
  const open = { checkoutAvailable: true, deliveryFeeToman: 0, freeDeliveryThresholdToman: 1, giftWrapFeeToman: null };
  const closed = { ...open, checkoutAvailable: false, deliveryFeeToman: null, freeDeliveryThresholdToman: null };

  it("enables Checkout when ordering is open and every line is purchasable", () => {
    expect(checkoutGate({ settings: open, hasUnpurchasable: false, checking: false })).toEqual({ disabled: false, reason: null });
  });
  it("blocks on an unpurchasable line with its reason", () => {
    expect(checkoutGate({ settings: open, hasUnpurchasable: true, checking: false })).toEqual({ disabled: true, reason: "unavailableLines" });
  });
  it("blocks on unconfigured delivery with the closed reason, even when a line is also unpurchasable", () => {
    expect(checkoutGate({ settings: closed, hasUnpurchasable: false, checking: false })).toEqual({ disabled: true, reason: "closed" });
    expect(checkoutGate({ settings: closed, hasUnpurchasable: true, checking: false })).toEqual({ disabled: true, reason: "closed" });
  });
  it("waits quietly (disabled, no reason) while the settings or the availability check are loading", () => {
    expect(checkoutGate({ settings: "loading", hasUnpurchasable: false, checking: false })).toEqual({ disabled: true, reason: null });
    expect(checkoutGate({ settings: open, hasUnpurchasable: false, checking: true })).toEqual({ disabled: true, reason: null });
  });
  it("does not claim ordering is closed when the settings could not be read; the checkout quote decides", () => {
    expect(checkoutGate({ settings: "unknown", hasUnpurchasable: false, checking: false })).toEqual({ disabled: false, reason: null });
    expect(checkoutGate({ settings: "unknown", hasUnpurchasable: true, checking: false })).toEqual({ disabled: true, reason: "unavailableLines" });
  });
});
