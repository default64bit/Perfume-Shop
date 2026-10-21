import { useQuery } from "@tanstack/vue-query";
import type { PerfumeDetail } from "~~/shared/schemas/perfume-detail";

export const perfumeDetailKey = (slug: string) => ["perfume", slug] as const;

/**
 * One perfume for the dedicated page and, later, the dialog: both use the same Vue Query key so a
 * perfume opened from the shop is not fetched twice. The detail is refetched on mount (never up to
 * the 60-second page-cache age), on window focus and every 30 seconds, so a size disabled by an admin
 * disappears (shop-page spec "Bottle size selection"). A failed load is shown with Retry; there is no
 * automatic retry. The first load is fetched on the server for the dedicated page.
 */
export function usePerfumeDetail(slug: Ref<string>) {
  const requestFetch = import.meta.server ? useRequestFetch() : null;
  const query = useQuery({
    queryKey: computed(() => perfumeDetailKey(slug.value)),
    queryFn: ({ queryKey }) =>
      (requestFetch ?? $fetch)<PerfumeDetail>(`/api/v1/catalog/perfumes/${encodeURIComponent(queryKey[1])}`, {
        headers: { accept: "application/json" },
        retry: 0,
      }),
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
    retry: false,
  });
  onServerPrefetch(async () => {
    try {
      await query.suspense();
    } catch {
      // The page turns a 404 into the storefront 404 and any other failure into the error state.
    }
  });
  const statusCode = computed(() => (query.error.value as { statusCode?: number; status?: number } | null)?.statusCode ?? (query.error.value as { status?: number } | null)?.status);
  return { query, detail: computed(() => query.data.value ?? null), notFound: computed(() => statusCode.value === 404) };
}
