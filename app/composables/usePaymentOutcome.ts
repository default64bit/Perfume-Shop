import { useQuery } from "@tanstack/vue-query";
import type { PaymentOutcomeResponse } from "~~/shared/schemas/payment-outcome";
import { parseApiError } from "~~/shared/utils/api-error-client";

export const paymentOutcomeKey = (orderId: string) => ["payment-outcome", orderId] as const;

/**
 * The result page's one read of an order's payment (checkout spec "Callback, settlement and the result
 * page"): fetched with the page (also on the server, this is a private page), never polled and never
 * refetched on focus; Refresh is the shopper's own action. Another shopper's order and an unknown id are
 * both `notFound`.
 */
export function usePaymentOutcome(orderId: MaybeRefOrGetter<string>) {
  const id = toRef(orderId);
  const requestFetch = import.meta.server ? useRequestFetch() : null;
  const query = useQuery({
    queryKey: computed(() => paymentOutcomeKey(id.value)),
    queryFn: () => (requestFetch ?? $fetch)<PaymentOutcomeResponse>(`/api/v1/me/orders/${id.value}/payment-outcome`, { headers: { accept: "application/json" } }),
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  // Registered on the server AND the client for the same reason as `useAuthSession`: matching ids.
  onServerPrefetch(async () => {
    await query.suspense();
  });
  return {
    outcome: computed(() => query.data.value ?? null),
    isPending: computed(() => query.isPending.value),
    notFound: computed(() => query.isError.value && parseApiError(query.error.value).status === 404),
    failed: computed(() => query.isError.value && parseApiError(query.error.value).status !== 404),
    refresh: () => query.refetch(),
    refreshing: computed(() => query.isFetching.value),
  };
}
