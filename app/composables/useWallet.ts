import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { WalletResponse, WalletTransaction, WalletTransactionsResponse } from "~~/shared/schemas/wallet";

export const WALLET_KEY = ["wallet"] as const;
export const WALLET_TRANSACTIONS_KEY = ["wallet", "transactions"] as const;

/**
 * The shopper's wallet balances and pending top-ups (wallet spec). The page is a private
 * server-rendered page, so it is fetched during SSR and hydrated (no skeleton flash); it refetches
 * when the page is mounted and when the window regains focus, and never polls.
 */
export function useWallet() {
  const queryClient = useQueryClient();
  const session = useAuthSession();
  const requestFetch = import.meta.server ? useRequestFetch() : null;

  const query = useQuery({
    queryKey: WALLET_KEY,
    queryFn: () => (requestFetch ?? $fetch)<WalletResponse>("/api/v1/me/wallet", { headers: { accept: "application/json" } }),
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    retry: false,
  });
  // Registered on the server AND the client for the same reason as `useAuthSession`: matching ids.
  onServerPrefetch(async () => {
    await query.suspense();
  });
  // Another account must never see this one's cached wallet.
  watch(
    () => session.isGuest.value,
    (guest) => {
      if (guest) queryClient.removeQueries({ queryKey: WALLET_KEY });
    },
  );

  return {
    wallet: query.data,
    isPending: computed(() => query.isPending.value),
    isError: computed(() => query.isError.value && query.data.value === undefined),
    retry: () => query.refetch(),
  };
}

/**
 * The posted ledger history, 20 entries per batch newest first, over the API's opaque keyset cursor.
 * A separate query from the balance, with its own loading and failure states; refetched on mount and
 * on window focus, never polled. A failure after the first batch keeps what is shown and offers a
 * retry of the next batch.
 */
export function useWalletTransactions() {
  const session = useAuthSession();
  const queryClient = useQueryClient();
  const requestFetch = import.meta.server ? useRequestFetch() : null;

  const query = useInfiniteQuery({
    queryKey: WALLET_TRANSACTIONS_KEY,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      (requestFetch ?? $fetch)<WalletTransactionsResponse>("/api/v1/me/wallet/transactions", {
        headers: { accept: "application/json" },
        ...(pageParam ? { query: { cursor: pageParam } } : {}),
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
  watch(
    () => session.isGuest.value,
    (guest) => {
      if (guest) queryClient.removeQueries({ queryKey: WALLET_TRANSACTIONS_KEY });
    },
  );

  // A refetch can shift entries between batches; each entry is shown once.
  const items = computed<WalletTransaction[]>(() => {
    const seen = new Set<string>();
    return (query.data.value?.pages ?? []).flatMap((page) => page.items).filter((item) => !seen.has(item.id) && seen.add(item.id));
  });
  const hasData = computed(() => query.data.value !== undefined);

  return {
    items,
    hasData,
    isPending: computed(() => query.isPending.value),
    /** The first batch could not be read. */
    isError: computed(() => query.isError.value && !hasData.value),
    /** A later batch (or a refetch) failed while earlier ones are shown. */
    isMoreError: computed(() => query.isError.value && hasData.value),
    hasNextPage: computed(() => query.hasNextPage.value),
    isFetchingNextPage: computed(() => query.isFetchingNextPage.value),
    retry: () => query.refetch(),
    showMore: () => query.fetchNextPage(),
  };
}
