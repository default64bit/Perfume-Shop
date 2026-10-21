import type { ShopSort, ShopState } from "~~/shared/schemas/shop-query";
import { normalizeShopQuery } from "~~/shared/utils/shop-url";
import { toggleFilter, withAvailable, withPriceRange, withSort, withoutPrice, type PriceBounds, type ShopFilterGroup } from "~~/shared/utils/shop-filters";

/**
 * The shop's filter and sort controls (shop-page spec "Filter groups and controls"): each change
 * rewrites the URL from the current state with history `replace`, so Back leaves the shop instead of
 * stepping through filter states, and the results reload from the first batch (the catalog query is
 * keyed by the URL's canonical state). Search is separate: it is a deliberate new query.
 *
 * A change made before the previous one's navigation settled builds on that change, so two quick
 * clicks both count. After a change, a grid scrolled out of view returns to its first card.
 */
export function useShopFilters() {
  const route = useRoute();
  const routes = useShopRoutes();
  const state = computed(() => normalizeShopQuery(route.query).state);
  /** The state a change in flight is moving to; the URL's own state once it settles. */
  const pending = shallowRef<ShopState | null>(null);
  const current = () => pending.value ?? state.value;
  async function go(next: ShopState) {
    pending.value = next;
    try {
      await navigateTo(routes.shopState(next), { replace: true });
    } finally {
      pending.value = null;
    }
    if (import.meta.client) {
      const results = document.querySelector("[data-slot='shop-results']");
      if (results && results.getBoundingClientRect().top < 0) results.scrollIntoView({ block: "start" });
    }
  }
  return {
    state,
    toggle: <G extends ShopFilterGroup>(group: G, value: ShopState[G][number]) => go(toggleFilter(current(), group, value)),
    setAvailable: (on: boolean) => go(withAvailable(current(), on)),
    setPrice: (range: readonly [number, number], bounds: PriceBounds) => go(withPriceRange(current(), range, bounds)),
    clearPrice: () => go(withoutPrice(current())),
    setSort: (sort: ShopSort) => go(withSort(current(), sort)),
  };
}
