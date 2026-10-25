import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { AdminCancellationList } from "~~/shared/schemas/cancellation-requests";
import { cancellationListApiQuery, type CancellationListState } from "~~/shared/utils/cancellation-list-url";
import { ADMIN_NAV_COUNTS_KEY } from "./useAdminNavCounts";
import { ADMIN_ORDERS_KEY } from "./useAdminOrders";

export const ADMIN_CANCELLATIONS_KEY = ["admin", "cancellation-requests"] as const;
const BASE = "/api/v1/admin/cancellation-requests";

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/** One page of the queue; the previous rows stay while the next page, tab or search loads. Never polled. */
export function useAdminCancellationList(state: Ref<CancellationListState>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_CANCELLATIONS_KEY, "list", JSON.stringify(cancellationListApiQuery(state.value))] as const),
    queryFn: () => request(BASE, { query: cancellationListApiQuery(state.value), headers: { accept: "application/json" } }) as Promise<AdminCancellationList>,
    placeholderData: keepPreviousData,
    // Client-only: a server-side run has no session cookie, so its 401 would show the session-ended dialog.
    enabled: import.meta.client,
    staleTime: 0,
    retry: false,
  });
}

/**
 * Approve and Reject on the order page's request panel. A success refetches the open order, both lists and
 * the menu badges (the Pending count and the Needs action count both move).
 */
export function useCancellationDecisions() {
  const queryClient = useQueryClient();
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ADMIN_ORDERS_KEY }),
      queryClient.invalidateQueries({ queryKey: ADMIN_CANCELLATIONS_KEY }),
      queryClient.invalidateQueries({ queryKey: ADMIN_NAV_COUNTS_KEY }),
    ]);
  };
  return {
    approve: useMutation({ mutationFn: (id: string) => request(`${BASE}/${id}/approve`, { method: "POST" }), onSuccess: refresh }),
    reject: useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => request(`${BASE}/${id}/reject`, { method: "POST", body: { reason } }), onSuccess: refresh }),
    /** After a refused decision (someone else was first): read everything again. */
    refresh,
  };
}
