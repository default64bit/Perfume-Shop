export const PROMOTION_STATUSES = ["disabled", "scheduled", "ended", "active"] as const;
export type PromotionStatus = (typeof PROMOTION_STATUSES)[number];

export interface PromotionStatusInput {
  enabled: boolean;
  startsAt: Date | string;
  endsAt: Date | string;
}

/**
 * Derived, never stored. Disabled, then scheduled (now is before the start), then ended (now is at
 * or after the end), otherwise active. The window is a pair of UTC instants.
 */
export function derivePromotionStatus(promotion: PromotionStatusInput, now: Date): PromotionStatus {
  if (!promotion.enabled) return "disabled";
  if (now.getTime() < new Date(promotion.startsAt).getTime()) return "scheduled";
  if (now.getTime() >= new Date(promotion.endsAt).getTime()) return "ended";
  return "active";
}
