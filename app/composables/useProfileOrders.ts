import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { OrderState } from "~~/shared/constants/database-enums";
import type { OrderCountsResponse, OrderDetail, OrderListItem, OrderListResponse } from "~~/shared/schemas/profile-orders";
import { parseApiError } from "~~/shared/utils/api-error-client";

export const PROFILE_ORDERS_KEY = ["profile-orders"] as const;

/**
 * The shopper's orders, 10 per batch newest first over the API's opaque keyset cursor, optionally of one
 * state (profile spec "Orders list"). A private server-rendered page, so the first batch is fetched during
 * SSR; refetched when the page opens and when the window regains focus, never polled. A failure after the
 * first batch keeps what is shown and offers a retry of the next batch.
 */
export function useProfileOrders(state: MaybeRefOrGetter<OrderState | null>) {
  const filter = toRef(state);
  const session = useAuthSession();
  const queryClient = useQueryClient();
  const requestFetch = import.meta.server ? useRequestFetch() : null;

  const query = useInfiniteQuery({
    queryKey: computed(() => [...PROFILE_ORDERS_KEY, "list", filter.value ?? "all"]),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      (requestFetch ?? $fetch)<OrderListResponse>("/api/v1/me/orders", {
        headers: { accept: "application/json" },
        query: { ...(filter.value ? { state: filter.value } : {}), ...(pageParam ? { cursor: pageParam } : {}) },
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    retry: false,
  });
  onServerPrefetch(async () => {
    await query.suspense();
  });
  // Another account must never see this one's cached orders.
  watch(
    () => session.isGuest.value,
    (guest) => {
      if (guest) queryClient.removeQueries({ queryKey: PROFILE_ORDERS_KEY });
    },
  );

  // A refetch can shift orders between batches; each order is shown once.
  const items = computed<OrderListItem[]>(() => {
    const seen = new Set<string>();
    return (query.data.value?.pages ?? []).flatMap((page) => page.items).filter((item) => !seen.has(item.id) && seen.add(item.id));
  });
  const hasData = computed(() => query.data.value !== undefined);
  return {
    items,
    hasData,
    isPending: computed(() => query.isPending.value),
    isError: computed(() => query.isError.value && !hasData.value),
    isMoreError: computed(() => query.isError.value && hasData.value),
    hasNextPage: computed(() => query.hasNextPage.value),
    isFetchingNextPage: computed(() => query.isFetchingNextPage.value),
    retry: () => query.refetch(),
    showMore: () => query.fetchNextPage(),
  };
}

/**
 * How many orders the shopper has in total and in each state, for the chips of the profile nav and the Orders
 * filter. Fetched in the browser only (the chips fill in after the page shows), under the orders key so any
 * order action that refreshes the orders refreshes the counts too. A failed read just leaves the chips out.
 */
export function useOrderCounts() {
  const query = useQuery({
    queryKey: [...PROFILE_ORDERS_KEY, "counts"],
    queryFn: () => $fetch<OrderCountsResponse>("/api/v1/me/orders/counts", { headers: { accept: "application/json" } }),
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    retry: false,
  });
  return computed(() => query.data.value ?? null);
}

export const profileOrderKey = (orderId: string) => [...PROFILE_ORDERS_KEY, "detail", orderId] as const;

/** One order for the dialog (profile spec "Order dialog"): another shopper's order and an unknown id are both `notFound`. */
export function useProfileOrder(orderId: MaybeRefOrGetter<string | null>) {
  const id = toRef(orderId);
  const query = useQuery({
    queryKey: computed(() => profileOrderKey(id.value ?? "none")),
    queryFn: () => $fetch<OrderDetail>(`/api/v1/me/orders/${id.value}`, { headers: { accept: "application/json" } }),
    enabled: computed(() => id.value !== null),
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    retry: false,
  });
  return {
    order: computed(() => (id.value ? (query.data.value ?? null) : null)),
    isPending: computed(() => id.value !== null && query.isPending.value),
    notFound: computed(() => query.isError.value && parseApiError(query.error.value).status === 404),
    failed: computed(() => query.isError.value && parseApiError(query.error.value).status !== 404),
    retry: () => query.refetch(),
  };
}

/** Drops what the orders reads hold so the list and the dialog read again (after an action, or a refused one). */
export function useRefreshOrders() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: PROFILE_ORDERS_KEY });
}
