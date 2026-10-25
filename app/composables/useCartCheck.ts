import { useQuery } from "@tanstack/vue-query";
import type { CartCheckResult } from "~~/shared/schemas/cart-check";
import { useCartStore } from "~/stores/cart";

/**
 * The availability and current prices of the cart's lines (shop-page spec "Cart availability
 * check"): one request when the cart opens, cached for 30 seconds on the client, never retried
 * automatically. A failure leaves the lines on their stored data. It never changes the stored cart.
 */
export function useCartCheck() {
  const cart = useCartStore();
  const keys = computed(() => cart.lines.map((line) => `${line.perfumeId}:${line.sizeMl}`));
  const query = useQuery({
    queryKey: computed(() => ["cart-check", [...keys.value].sort().join(",")] as const),
    queryFn: () => $fetch<CartCheckResult>("/api/v1/catalog/cart-check", { query: { lines: keys.value.join(",") }, headers: { accept: "application/json" }, retry: 0 }),
    enabled: computed(() => import.meta.client && cart.hydrated && keys.value.length > 0),
    staleTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const byKey = computed(() => new Map((query.data.value?.lines ?? []).map((line) => [`${line.perfumeId}:${line.sizeMl}`, line])));
  return {
    byKey,
    failed: computed(() => query.isError.value && !query.data.value),
    /** The first check is still in flight (nothing known about the lines yet). */
    pending: computed(() => query.isFetching.value && !query.data.value),
    retry: () => query.refetch(),
  };
}
