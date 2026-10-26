import { useQuery } from "@tanstack/vue-query";
import type { FilterOptions } from "~~/shared/schemas/filter-options";

export const SHOP_FILTER_OPTIONS_KEY = ["shop-filter-options"] as const;

/**
 * The shop filter rail's options (brands, notes, occasions, price bounds). Fetched with the page on
 * the server so the rail is in the first HTML; a failure leaves the rail's static groups usable and
 * offers a Retry. Both locales arrive in one response, ordered for the active locale.
 */
export function useShopFilterOptions() {
  const { locale } = useI18n();
  const requestFetch = import.meta.server ? useRequestFetch() : null;
  const query = useQuery({
    queryKey: computed(() => [...SHOP_FILTER_OPTIONS_KEY, locale.value === "en" ? "en" : "fa"] as const),
    queryFn: ({ queryKey }) =>
      (requestFetch ?? $fetch)<FilterOptions>(`/api/v1/catalog/filter-options?locale=${queryKey[1]}`, {
        headers: { accept: "application/json" },
        retry: 0,
      }),
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  // Registered on the server and the client like the catalog's, so generated ids stay in step.
  onServerPrefetch(async () => {
    try {
      await query.suspense();
    } catch {
      // A failed options request renders the rail's error row; it must not fail the page.
    }
  });
  return {
    options: computed(() => query.data.value),
    status: computed<"loading" | "error" | "ready">(() => {
      if (query.data.value) return "ready";
      if (query.isFetching.value) return "loading";
      return query.isError.value ? "error" : "loading";
    }),
    retry: () => query.refetch(),
  };
}
