import { useQuery } from "@tanstack/vue-query";
import type { CheckoutSettings } from "~~/shared/schemas/checkout-settings";

export const CHECKOUT_SETTINGS_KEY = ["checkout-settings"] as const;

/**
 * The public checkout settings (closed-checkout state and the free-delivery threshold) for the cart
 * page and the header dropdown. Client-only: the cart itself exists only in the browser. A failed read
 * leaves `settings` undefined; callers then neither show a hint nor claim ordering is closed.
 */
export function useCheckoutSettings() {
  const query = useQuery({
    queryKey: CHECKOUT_SETTINGS_KEY,
    queryFn: () => $fetch<CheckoutSettings>("/api/v1/public/checkout-settings", { headers: { accept: "application/json" } }),
    enabled: import.meta.client,
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  return {
    settings: computed(() => query.data.value),
    state: computed<CheckoutSettings | "loading" | "unknown">(() => query.data.value ?? (query.isError.value ? "unknown" : "loading")),
  };
}
