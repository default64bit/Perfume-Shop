import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { AdminWalletDetail, AdminWalletList, AdminWalletTransactionList, WalletAdjustmentBody, WalletAdjustmentResult } from "~~/shared/schemas/admin-wallets";
import { buildWalletListUrlQuery, type WalletListState } from "~~/shared/utils/wallet-list-url";

export const ADMIN_WALLETS_KEY = ["admin", "wallets"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/** One page of the Wallets list; the previous rows stay while the next page or filter loads. */
export function useAdminWalletsList(state: Ref<WalletListState>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_WALLETS_KEY, "list", JSON.stringify(buildWalletListUrlQuery(state.value))] as const),
    queryFn: () => request("/api/v1/admin/wallets", { query: buildWalletListUrlQuery(state.value), headers: { accept: "application/json" } }) as Promise<AdminWalletList>,
    placeholderData: keepPreviousData,
    // Client-only: a server-side run has no session cookie, so its 401 would flip the session-ended
    // dialog on in the server-rendered state. The page shows its loading skeleton until hydration.
    enabled: import.meta.client,
    // Refetched when the list is opened again (a balance may have changed); never polled.
    staleTime: 0,
    retry: false,
  });
}

// The detail page's queries: each refetches on mount and on window focus, and nothing polls.
const REFRESH = { staleTime: 0, refetchOnMount: "always", refetchOnWindowFocus: true, refetchInterval: false, retry: false } as const;

/** One user's header, balances, holds and pending payments. Keyed by user id, so it works for a user with no wallet row. */
export function useAdminWallet(userId: Ref<string>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_WALLETS_KEY, "detail", userId.value] as const),
    queryFn: () => request(`/api/v1/admin/wallets/${userId.value}`, { headers: { accept: "application/json" } }) as Promise<AdminWalletDetail>,
    enabled: import.meta.client,
    ...REFRESH,
  });
}

/** One page of the user's ledger; only asked for when the admin holds `view-wallet-transactions`. */
export function useAdminWalletTransactions(userId: Ref<string>, page: Ref<number>, allowed: Ref<boolean>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_WALLETS_KEY, "history", userId.value, page.value] as const),
    queryFn: () =>
      request(`/api/v1/admin/wallets/${userId.value}/transactions`, { query: page.value > 1 ? { page: page.value } : {}, headers: { accept: "application/json" } }) as Promise<AdminWalletTransactionList>,
    placeholderData: keepPreviousData,
    enabled: computed(() => import.meta.client && allowed.value),
    ...REFRESH,
  });
}

/** The `availableToman` of a `422 insufficient_funds` answer: what could be deducted right now. */
export const availableTomanOf = (error: unknown): number | null => {
  const value = (error as { data?: { data?: { availableToman?: unknown } } } | null)?.data?.data?.availableToman;
  return typeof value === "number" ? value : null;
};

/**
 * Posts one wallet adjustment. A success refreshes everything about wallets (the detail, the history
 * and the list's balances); errors surface to the dialog, which keeps its input.
 */
export function useAdjustWallet() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, body }: { userId: string; body: WalletAdjustmentBody }) =>
      request(`/api/v1/admin/wallets/${userId}/adjustments`, { method: "POST", body }) as Promise<WalletAdjustmentResult>,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ADMIN_WALLETS_KEY }),
  });
}
