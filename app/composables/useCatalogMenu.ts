import { useQuery } from "@tanstack/vue-query";
import type { CatalogMenu } from "~~/shared/schemas/catalog-menu";

export const CATALOG_MENU_KEY = ["catalog-menu"] as const;

/**
 * The Shop mega menu's data. It never loads with the page: `request()` (pointer-enter or focus of the
 * Shop trigger, otherwise the first open) switches the query on. Both locales arrive in one
 * response, cached for five minutes.
 */
export function useCatalogMenu() {
  const requested = ref(false);
  const query = useQuery({
    queryKey: CATALOG_MENU_KEY,
    queryFn: () => $fetch<CatalogMenu>("/api/v1/catalog/menu", { headers: { accept: "application/json" } }),
    enabled: requested,
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  return {
    menu: query.data,
    isLoading: computed(() => query.isPending.value && query.isFetching.value),
    isError: query.isError,
    request: () => (requested.value = true),
    retry: () => query.refetch(),
  };
}
