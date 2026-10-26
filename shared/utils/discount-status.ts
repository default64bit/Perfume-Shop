export const DISCOUNT_STATUSES = ["active", "scheduled", "ended", "disabled", "used_up"] as const;
export type DiscountStatus = (typeof DISCOUNT_STATUSES)[number];

export interface DiscountStatusInput {
  enabled: boolean;
  startsAt: Date | string;
  endsAt: Date | string;
  maxRedemptions: number | null;
  /** Pending reservations plus paid redemptions. */
  usedCount: number;
}

/**
 * The code status, derived and never stored (admin-discounts spec "Code status"), in this order:
 * Disabled, Used up, Scheduled (now before the start), Ended (now at or after the end), Active. The
 * window is a pair of UTC instants; `Asia/Tehran` only matters when a person reads or types one.
 */
export function deriveDiscountStatus(code: DiscountStatusInput, now: Date): DiscountStatus {
  if (!code.enabled) return "disabled";
  if (code.maxRedemptions !== null && code.usedCount >= code.maxRedemptions) return "used_up";
  if (now.getTime() < new Date(code.startsAt).getTime()) return "scheduled";
  if (now.getTime() >= new Date(code.endsAt).getTime()) return "ended";
  return "active";
}
