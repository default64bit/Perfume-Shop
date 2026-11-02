import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { RevealedDestination } from "~~/shared/schemas/admin-refunds";
import type { BulkResult, ReconciliationCaseDetail, ReconciliationList, RequestDetailsResult, ResolveResult } from "~~/shared/schemas/admin-reconciliation";
import { reconciliationListApiQuery, type ReconciliationListState } from "~~/shared/utils/reconciliation-list-url";
import { ADMIN_NAV_COUNTS_KEY } from "./useAdminNavCounts";
import { ADMIN_ORDERS_KEY } from "./useAdminOrders";
import { ADMIN_WALLETS_KEY } from "./useAdminWallets";

export const ADMIN_RECONCILIATION_KEY = ["admin", "reconciliation"] as const;
const BASE = "/api/v1/admin/reconciliation-cases";

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/** One page of the queue; the previous rows stay while the next page, tab or search loads. Read-only, never polled. */
export function useReconciliationList(state: Ref<ReconciliationListState>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_RECONCILIATION_KEY, "list", JSON.stringify(reconciliationListApiQuery(state.value))] as const),
    queryFn: () => request(BASE, { query: reconciliationListApiQuery(state.value), headers: { accept: "application/json" } }) as Promise<ReconciliationList>,
    placeholderData: keepPreviousData,
    // Client-only: a server-side run has no session cookie, so its 401 would show the session-ended dialog.
    enabled: import.meta.client,
    staleTime: 0,
    retry: false,
  });
}

/** One case for the Sheet (an unknown id is a `404` the Sheet words as "This case doesn't exist."). Read again on every open; never polled. */
export function useReconciliationCase(id: Ref<string | undefined>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_RECONCILIATION_KEY, "one", id.value ?? ""] as const),
    queryFn: () => request(`${BASE}/${id.value}`, { headers: { accept: "application/json" } }) as Promise<ReconciliationCaseDetail>,
    enabled: computed(() => import.meta.client && Boolean(id.value)),
    refetchOnMount: "always",
    staleTime: 0,
    retry: false,
  });
}

/**
 * The decisions on cases. Every success reads the queue, the open case, the menu badge and the order pages again (an order's
 * Payment-under-review flag and the wallet's pending rows follow the case); errors surface to the caller, which maps the code.
 */
export function useReconciliationMutations() {
  const queryClient = useQueryClient();
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ADMIN_RECONCILIATION_KEY }),
      queryClient.invalidateQueries({ queryKey: ADMIN_NAV_COUNTS_KEY }),
      queryClient.invalidateQueries({ queryKey: ADMIN_ORDERS_KEY }),
      queryClient.invalidateQueries({ queryKey: ADMIN_WALLETS_KEY }),
    ]);
  };
  return {
    resolve: useMutation({ mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => request(`${BASE}/${id}/resolve`, { method: "POST", body }) as Promise<ResolveResult>, onSuccess: refresh }),
    requestDetails: useMutation({ mutationFn: ({ id }: { id: string }) => request(`${BASE}/${id}/request-return-details`, { method: "POST" }) as Promise<RequestDetailsResult>, onSuccess: refresh }),
    bulk: useMutation({ mutationFn: (body: { caseIds: string[]; evidenceReference: string; reason: string }) => request(`${BASE}/bulk-no-funds`, { method: "POST", body }) as Promise<BulkResult>, onSuccess: refresh }),
    /** After a refused decision (someone else was first): read everything again. */
    refresh,
  };
}

/**
 * The audited reveal of a case's return destination. A mutation, so nothing is cached or refetched: the caller holds the
 * value in component state only, for at most a minute.
 */
export function useRevealCaseDestination() {
  return useMutation({
    mutationFn: ({ id }: { id: string }) => request(`${BASE}/${id}/destination/reveal`, { method: "POST", headers: { accept: "application/json" } }) as Promise<RevealedDestination>,
    retry: false,
    gcTime: 0,
  });
}
