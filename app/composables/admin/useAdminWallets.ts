import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import type { AdminWalletList } from "~~/shared/schemas/admin-wallets";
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
