import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from "@tanstack/vue-query";
import type { OrderState } from "~~/shared/constants/database-enums";
import type { AdminOrderDetail, FulfillmentTarget } from "~~/shared/schemas/admin-order-detail";
import type { RefundMethod, RevealedDestination } from "~~/shared/schemas/admin-refunds";
import type { AdminOrderList } from "~~/shared/schemas/admin-orders";
import type { AdminOrderBoardColumn } from "~~/shared/schemas/admin-orders-board";
import { moveCard } from "~~/shared/utils/order-board";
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

/** The Board's search and filters (the list's `q`, `from`, `to`, `flag`). */
export type BoardFilters = Pick<OrderListState, "q" | "from" | "to" | "flag">;
const boardQuery = (filters: BoardFilters) => Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== undefined)) as Record<string, string>;
export const adminOrderBoardKey = (state: OrderState, filters: BoardFilters) => [...ADMIN_ORDERS_KEY, "board", state, JSON.stringify(boardQuery(filters))] as const;

/**
 * One Board column (admin-orders spec "Board view"): 20 cards, then the next 20 on Show more. Refetched when the
 * window regains focus and after the admin's own moves; never polled.
 */
export function useAdminOrderBoardColumn(state: OrderState, filters: Ref<BoardFilters>) {
  return useInfiniteQuery({
    queryKey: computed(() => adminOrderBoardKey(state, filters.value)),
    queryFn: ({ pageParam }) => request(`${BASE}/board`, { query: { ...boardQuery(filters.value), state, offset: pageParam }, headers: { accept: "application/json" } }) as Promise<AdminOrderBoardColumn>,
    initialPageParam: 0,
    getNextPageParam: (last: AdminOrderBoardColumn) => last.nextOffset ?? undefined,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: true,
    enabled: import.meta.client,
    retry: false,
  });
}

type BoardData = InfiniteData<AdminOrderBoardColumn, number>;

/**
 * Moves a card between two cached columns at once (the optimistic part of a Board move) and returns how to undo it.
 * The source loses the card from whichever page holds it; the target's first page gains it in column order.
 */
export function useOptimisticBoardMove() {
  const queryClient = useQueryClient();
  return (id: string, from: OrderState, to: OrderState, filters: BoardFilters): (() => void) => {
    const sourceKey = adminOrderBoardKey(from, filters);
    const targetKey = adminOrderBoardKey(to, filters);
    const before = { source: queryClient.getQueryData<BoardData>(sourceKey), target: queryClient.getQueryData<BoardData>(targetKey) };
    const card = before.source?.pages.flatMap((page) => page.items).find((item) => item.id === id);
    if (!before.source || !card) return () => {};
    const now = new Date().toISOString();
    queryClient.setQueryData<BoardData>(sourceKey, {
      ...before.source,
      pages: before.source.pages.map((page) => ({ ...page, items: page.items.filter((item) => item.id !== id), total: Math.max(0, page.total - 1) })),
    });
    if (before.target) {
      const [first, ...rest] = before.target.pages;
      if (first) {
        const { target } = moveCard([card], first.items, id, to, now);
        queryClient.setQueryData<BoardData>(targetKey, { ...before.target, pages: [{ ...first, items: target, total: first.total + 1 }, ...rest.map((page) => ({ ...page, total: page.total + 1 }))] });
      }
    }
    return () => {
      queryClient.setQueryData(sourceKey, before.source);
      queryClient.setQueryData(targetKey, before.target);
    };
  };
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
