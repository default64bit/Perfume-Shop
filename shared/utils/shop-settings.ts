/** Both delivery amounts are set. A saved fee of 0 counts as set; a missing value is never read as zero. */
export function deliveryConfigured(settings: { deliveryFeeToman: number | null; freeDeliveryThresholdToman: number | null }): boolean {
  return settings.deliveryFeeToman !== null && settings.freeDeliveryThresholdToman !== null;
}

/** The example code the tracking card previews its link with. */
export const TRACKING_EXAMPLE_CODE = "ABC123";

/** The external tracking link: the shop's prefix plus the URL-encoded code, or null when no prefix is configured. */
export function trackingLink(prefix: string | null, code: string): string | null {
  return prefix ? `${prefix}${encodeURIComponent(code)}` : null;
}

/** An error code (`out_of_range`) as its message-key segment (`outOfRange`); message keys are lowerCamel. */
export const errorKey = (code: string) => code.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
