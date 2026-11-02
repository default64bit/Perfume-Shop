import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import type { AdminProductList } from "~~/shared/schemas/admin-products";
import { buildProductListUrlQuery, type ProductListState } from "~~/shared/utils/product-list-url";

export const ADMIN_PRODUCTS_KEY = ["admin", "products"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

export function useAdminProductsList(state: Ref<ProductListState>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_PRODUCTS_KEY, "list", JSON.stringify(buildProductListUrlQuery(state.value))] as const),
    queryFn: () => request("/api/v1/admin/products", { query: buildProductListUrlQuery(state.value), headers: { accept: "application/json" } }) as Promise<AdminProductList>,
    placeholderData: keepPreviousData,
    // Client-only: a server-side run has no session cookie, so its 401 would flip the session-ended
    // dialog on in the server-rendered state. The page shows its loading skeleton until hydration.
    enabled: import.meta.client,
    retry: false,
  });
}
