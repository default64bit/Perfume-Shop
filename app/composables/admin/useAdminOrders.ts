import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { OrderState } from "~~/shared/constants/database-enums";
import type { AdminOrderDetail, FulfillmentTarget } from "~~/shared/schemas/admin-order-detail";
import type { RefundMethod, RevealedDestination } from "~~/shared/schemas/admin-refunds";
import type { AdminOrderList } from "~~/shared/schemas/admin-orders";
import { ADMIN_NAV_COUNTS_KEY } from "./useAdminNavCounts";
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

export const adminOrderKey = (id: string) => [...ADMIN_ORDERS_KEY, "one", id] as const;
const BASE = "/api/v1/admin/orders";

/** One order for the detail page and the packing slip. Refetched on every mount; never polled. */
export function useAdminOrder(id: Ref<string | undefined>) {
  return useQuery({
    queryKey: computed(() => adminOrderKey(id.value ?? "") as readonly unknown[]),
    queryFn: () => request(`${BASE}/${id.value}`, { headers: { accept: "application/json" } }) as Promise<AdminOrderDetail>,
    enabled: computed(() => import.meta.client && Boolean(id.value)),
    refetchOnMount: "always",
    staleTime: 0,
    retry: false,
  });
}

/**
 * The three fulfillment actions. Every success refetches the open order, the lists and the menu badge (the
 * Needs action count moves when an order leaves the queue); errors surface to the caller, which maps the code.
 */
export function useOrderMutations() {
  const queryClient = useQueryClient();
  const refresh = async () => {
    await Promise.all([queryClient.invalidateQueries({ queryKey: ADMIN_ORDERS_KEY }), queryClient.invalidateQueries({ queryKey: ADMIN_NAV_COUNTS_KEY })]);
  };
  const send = (url: string, method: string, body: unknown) => request(url, { method, body });
  return {
    transition: useMutation({ mutationFn: ({ id, body }: { id: string; body: { to: FulfillmentTarget; expectedState: OrderState; trackingCode?: string | null } }) => send(`${BASE}/${id}/transitions`, "POST", body), onSuccess: refresh }),
    editTracking: useMutation({ mutationFn: ({ id, trackingCode }: { id: string; trackingCode: string | null }) => send(`${BASE}/${id}/tracking`, "PUT", { trackingCode }), onSuccess: refresh }),
    refund: useMutation({ mutationFn: ({ id, body }: { id: string; body: { method: RefundMethod; expectedState: OrderState } }) => send(`${BASE}/${id}/refund`, "POST", body), onSuccess: refresh }),
    recordTransfer: useMutation({ mutationFn: ({ id, body }: { id: string; body: { externalReference: string; transferredOn: string } }) => send(`${BASE}/${id}/refund/complete`, "POST", body), onSuccess: refresh }),
    switchToWallet: useMutation({ mutationFn: ({ id }: { id: string }) => send(`${BASE}/${id}/refund/switch-to-wallet`, "POST", undefined), onSuccess: refresh }),
    correct: useMutation({ mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => send(`${BASE}/${id}/delivery-corrections`, "POST", body), onSuccess: refresh }),
  };
}

/**
 * The audited reveal of a refund destination. A mutation, so nothing is cached or refetched: the caller holds the
 * value in component state only, for at most a minute.
 */
export function useRevealDestination() {
  return useMutation({
    mutationFn: ({ id }: { id: string }) => request(`${BASE}/${id}/refund/destination/reveal`, { method: "POST", headers: { accept: "application/json" } }) as Promise<RevealedDestination>,
    retry: false,
    gcTime: 0,
  });
}
