import { useInfiniteQuery } from "@tanstack/vue-query";
import type { PerfumeReviewsPage } from "~~/shared/schemas/perfume-reviews";

export const perfumeReviewsKey = (slug: string) => ["perfume-reviews", slug] as const;

/**
 * The verified reviews of one perfume, ten at a time (shop-page spec "Reading reviews"). The first
 * page is fetched with the page on the server; further pages load only on request ("Show more
 * reviews"), never by scrolling, and a failed page is retried by the shopper only. `enabled` is false
 * while the perfume's rating says there is nothing to load.
 */
export function usePerfumeReviews(slug: Ref<string>, enabled: Ref<boolean>) {
  const requestFetch = import.meta.server ? useRequestFetch() : null;
  const query = useInfiniteQuery({
    queryKey: computed(() => perfumeReviewsKey(slug.value)),
    queryFn: ({ queryKey, pageParam }) =>
      (requestFetch ?? $fetch)<PerfumeReviewsPage>(`/api/v1/catalog/perfumes/${encodeURIComponent(queryKey[1])}/reviews${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ""}`, {
        headers: { accept: "application/json" },
        retry: 0,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  onServerPrefetch(async () => {
    if (!enabled.value) return;
    try {
      await query.suspense();
    } catch {
      // A failed first page renders the error row; it must not fail the page.
    }
  });

  const items = computed(() => {
    const seen = new Set<string>();
    return (query.data.value?.pages ?? []).flatMap((page) => page.items).filter((item) => !seen.has(item.id) && !!seen.add(item.id));
  });
  return {
    items,
    status: computed<"idle" | "loading" | "error" | "ready">(() => {
      if (!enabled.value) return "idle";
      if (query.data.value) return "ready";
      return query.isError.value ? "error" : "loading";
    }),
    hasNextPage: computed(() => query.hasNextPage.value),
    isFetchingNextPage: computed(() => query.isFetchingNextPage.value),
    nextPageError: computed(() => query.isFetchNextPageError.value),
    pageCount: computed(() => query.data.value?.pages.length ?? 0),
    fetchNextPage: () => void query.fetchNextPage(),
    retry: () => void query.refetch(),
  };
}
