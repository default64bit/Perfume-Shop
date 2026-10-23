import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { toast } from "vue-sonner";
import type { FavoriteItem, FavoriteItemsResponse, FavoriteLookupResult } from "~~/shared/schemas/favorites";
import { flattenItems, withItemRestored, withoutItem, type FavoriteItemsCache } from "~~/shared/utils/favorite-items";
import { FAVORITES_KEY, favoriteUrl } from "./useFavorites";

export const FAVORITE_ITEMS_KEY = [...FAVORITES_KEY, "items"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/**
 * The Favorites page's list (profile spec "Favorite perfumes"): 20 per batch newest first over the
 * API's opaque keyset cursor, fetched during SSR and hydrated, refetched when the page opens and
 * when the window regains focus, never polled. It lives under the shared `favorites` query key, so a
 * heart toggled anywhere else refreshes it and a Remove here refreshes the hearts. Remove is
 * optimistic: the row leaves at once, the heart lookups drop the perfume, and a failed write puts
 * the row back with an error toast.
 */
export function useFavoriteItems() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const session = useAuthSession();
  const requestFetch = import.meta.server ? useRequestFetch() : null;

  const query = useInfiniteQuery({
    queryKey: FAVORITE_ITEMS_KEY,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      (requestFetch ?? $fetch)<FavoriteItemsResponse>("/api/v1/me/favorites/items", {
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
  // Another account must never see this one's cached favorites.
  watch(
    () => session.isGuest.value,
    (guest) => {
      if (guest) queryClient.removeQueries({ queryKey: FAVORITES_KEY });
    },
  );

  const items = computed<FavoriteItem[]>(() => flattenItems(query.data.value as FavoriteItemsCache | undefined));
  const hasData = computed(() => query.data.value !== undefined);

  /** The heart lookups (`["favorites", "id,id"]`), which hold the favorited ids of the perfumes on screen elsewhere. */
  const lookupFilter = { queryKey: FAVORITES_KEY, predicate: (q: { queryKey: readonly unknown[] }) => q.queryKey[1] !== "items" };

  const removal = useMutation({
    mutationFn: ({ perfumeId }: { perfumeId: string; item: FavoriteItem }) => request(favoriteUrl(perfumeId), { method: "DELETE" }),
    onError: (_error, { item }) => {
      queryClient.setQueryData<FavoriteItemsCache>(FAVORITE_ITEMS_KEY, (current) => (current ? withItemRestored(current, item) : current));
      toast.error(t("profile.favorites.removeFailed"));
    },
    // The server is the truth afterwards: the list, and every heart that looks the perfume up.
    onSettled: () => queryClient.invalidateQueries({ queryKey: FAVORITES_KEY }),
    retry: false,
  });

  /** Removes the favorite at once; the caller moves focus. Returns false when the row is not in the list. */
  async function remove(perfumeId: string): Promise<boolean> {
    const item = items.value.find((candidate) => candidate.perfumeId === perfumeId);
    if (!item) return false;
    // A refetch in flight must not bring the row back over the optimistic removal.
    await queryClient.cancelQueries({ queryKey: FAVORITE_ITEMS_KEY });
    queryClient.setQueryData<FavoriteItemsCache>(FAVORITE_ITEMS_KEY, (current) => (current ? withoutItem(current, perfumeId) : current));
    queryClient.setQueriesData<FavoriteLookupResult>(lookupFilter, (current) => (current ? { favoriteIds: current.favoriteIds.filter((id) => id !== perfumeId) } : current));
    removal.mutate({ perfumeId, item });
    return true;
  }

  return {
    items,
    hasData,
    isPending: computed(() => query.isPending.value),
    /** The first batch could not be read. */
    isError: computed(() => query.isError.value && !hasData.value),
    /** A later batch (or a refetch) failed while earlier rows are shown. */
    isMoreError: computed(() => query.isError.value && hasData.value),
    hasNextPage: computed(() => query.hasNextPage.value),
    isFetchingNextPage: computed(() => query.isFetchingNextPage.value),
    retry: () => query.refetch(),
    showMore: () => query.fetchNextPage(),
    remove,
  };
}
