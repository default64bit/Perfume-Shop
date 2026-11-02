import type { ShopSort, ShopState } from "../schemas/shop-query";

/** The shop's multi-select filter groups, in the order the panel shows them. */
export type ShopFilterGroup = "gender" | "temperature" | "occasion" | "note" | "brand";

/** The price slider's step in integer Toman (shop-page spec "Price range"). */
export const PRICE_STEP = 10_000;

/** Adds `value` to its group, or removes it when already selected. Every other parameter is kept. */
export function toggleFilter<G extends ShopFilterGroup>(state: ShopState, group: G, value: ShopState[G][number]): ShopState {
  const current = state[group] as string[];
  const next = current.includes(value) ? current.filter((entry) => entry !== value) : [...current, value];
  return { ...state, [group]: next };
}

/** `available=1` on or off. */
export const withAvailable = (state: ShopState, on: boolean): ShopState => ({ ...state, available: on });

export const withSort = (state: ShopState, sort: ShopSort): ShopState => ({ ...state, sort });

export interface PriceBounds {
  min: number;
  max: number;
}

/**
 * The slider's range: the data bounds rounded outward to the step, so the top knob can reach the
 * highest price. `null` (no slider) when nothing is published or every price falls in one step.
 */
export function sliderBoundsOf(bounds: { min: number | null; max: number | null }): PriceBounds | null {
  if (bounds.min === null || bounds.max === null) return null;
  const min = Math.floor(bounds.min / PRICE_STEP) * PRICE_STEP;
  const max = Math.ceil(bounds.max / PRICE_STEP) * PRICE_STEP;
  return max > min ? { min, max } : null;
}

const clamp = (value: number, bounds: PriceBounds) => Math.min(Math.max(value, bounds.min), bounds.max);

/** The knob positions for a URL state: an absent bound rests at its end, a value outside the range is clamped. */
export function priceRangeOf(state: ShopState, bounds: PriceBounds): [number, number] {
  return [clamp(state.priceMin ?? bounds.min, bounds), clamp(state.priceMax ?? bounds.max, bounds)];
}

/** Writes the knob positions into the state; a knob resting at its bound leaves that parameter out. */
export function withPriceRange(state: ShopState, [low, high]: readonly [number, number], bounds: PriceBounds): ShopState {
  const next: ShopState = { ...state, priceMin: low > bounds.min ? low : undefined, priceMax: high < bounds.max ? high : undefined };
  return next;
}

/** Removes the price range (both bounds). */
export const withoutPrice = (state: ShopState): ShopState => ({ ...state, priceMin: undefined, priceMax: undefined });

/** How many filter groups are active: each multi-select group with a value, the price range, and `available`. */
export function activeGroupCount(state: ShopState): number {
  const groups: ShopFilterGroup[] = ["gender", "temperature", "occasion", "note", "brand"];
  return (
    groups.filter((group) => state[group].length > 0).length +
    (state.priceMin !== undefined || state.priceMax !== undefined ? 1 : 0) +
    (state.available ? 1 : 0)
  );
}
