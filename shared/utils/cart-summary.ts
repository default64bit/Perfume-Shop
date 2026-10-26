import type { CheckoutSettings } from "../schemas/checkout-settings";

export type FreeDeliveryHint = { kind: "threshold"; thresholdToman: number } | { kind: "remaining"; remainingToman: number };

/**
 * The cart page's free-delivery hint (checkout spec "Cart page"): absent while the threshold is unset;
 * "Add Y more" below it; "Free delivery from X" once the estimated subtotal reaches it (and for an empty one).
 */
export function freeDeliveryHint(subtotalToman: number, thresholdToman: number | null): FreeDeliveryHint | null {
  if (thresholdToman === null) return null;
  if (subtotalToman > 0 && subtotalToman < thresholdToman) return { kind: "remaining", remainingToman: thresholdToman - subtotalToman };
  return { kind: "threshold", thresholdToman };
}

export type CheckoutBlock = "closed" | "unavailableLines";

/**
 * Whether Checkout can be pressed, and the reason line when it cannot. Closed ordering outranks
 * unpurchasable lines (removing them could not help). While the settings or the availability check are
 * still loading the button waits without a reason; unreadable settings never claim ordering is closed
 * (the checkout quote answers `checkout_unavailable` itself).
 */
export function checkoutGate(input: {
  settings: CheckoutSettings | "loading" | "unknown";
  hasUnpurchasable: boolean;
  checking: boolean;
}): { disabled: boolean; reason: CheckoutBlock | null } {
  if (input.settings === "loading" || input.checking) return { disabled: true, reason: null };
  if (input.settings !== "unknown" && !input.settings.checkoutAvailable) return { disabled: true, reason: "closed" };
  if (input.hasUnpurchasable) return { disabled: true, reason: "unavailableLines" };
  return { disabled: false, reason: null };
}
