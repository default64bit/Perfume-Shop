import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import type { AdminOrderList } from "~~/shared/schemas/admin-orders";
import { orderListApiQuery, type OrderListState } from "~~/shared/utils/order-list-url";

export const ADMIN_ORDERS_KEY = ["admin", "orders"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/** One page of the Orders list; the previous rows stay while the next page or filter loads. Read-only, never polled. */
export function useAdminOrdersList(state: Ref<OrderListState>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_ORDERS_KEY, "list", JSON.stringify(orderListApiQuery(state.value))] as const),
    queryFn: () => request("/api/v1/admin/orders", { query: orderListApiQuery(state.value), headers: { accept: "application/json" } }) as Promise<AdminOrderList>,
    placeholderData: keepPreviousData,
    // Client-only: a server-side run has no session cookie, so its 401 would flip the session-ended
    // dialog on in the server-rendered state. The page shows its loading skeleton until hydration.
    enabled: import.meta.client,
    retry: false,
  });
}
