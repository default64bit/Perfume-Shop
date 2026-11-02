import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { AdminBottleSizeList, AdminBottleSizePricePanel, AdminBottleSizeRow, BottleSizePriceScope, BottleSizePricesSaved } from "~~/shared/schemas/admin-bottle-sizes";
import { adminPrerequisitesKey } from "~/composables/admin/useAdminPrerequisites";
import { ADMIN_PRODUCTS_KEY } from "~/composables/admin/useAdminProducts";

export const ADMIN_BOTTLE_SIZES_KEY = ["admin", "bottle-sizes"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;
const BASE = "/api/v1/admin/bottle-sizes";

export function useAdminBottleSizesList(params: Ref<{ page: number }>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_BOTTLE_SIZES_KEY, "list", params.value.page] as const),
    queryFn: () => request(BASE, { query: { page: params.value.page }, headers: { accept: "application/json" } }) as Promise<AdminBottleSizeList>,
    placeholderData: keepPreviousData,
    // Client-only: a server-side run has no session cookie, so its 401 would flip the session-ended
    // dialog on in the server-rendered state. The page shows its loading skeleton until hydration.
    enabled: import.meta.client,
    retry: false,
  });
}

/**
 * Mutations of the Bottle sizes page. They refresh the lists, the Products checklist ("Enabled bottle
 * size") and the product pages (their Prices tab shows the enabled sizes) once settled, also after a
 * refusal, because a refused action usually means the size changed under the admin. Errors surface to the caller.
 */
export function useBottleSizeMutations() {
  const queryClient = useQueryClient();
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ADMIN_BOTTLE_SIZES_KEY }),
      queryClient.invalidateQueries({ queryKey: adminPrerequisitesKey }),
      queryClient.invalidateQueries({ queryKey: ADMIN_PRODUCTS_KEY }),
    ]);
  };
  return {
    create: useMutation({ mutationFn: (input: { sizeMl: string | number }) => request(BASE, { method: "POST", body: input }) as Promise<AdminBottleSizeRow>, onSuccess: refresh }),
    enable: useMutation({ mutationFn: (id: string) => request(`${BASE}/${id}/enable`, { method: "POST" }) as Promise<AdminBottleSizeRow>, onSettled: refresh }),
    remove: useMutation({ mutationFn: (id: string) => request(`${BASE}/${id}`, { method: "DELETE" }), onSettled: refresh }),
    disable: useMutation({ mutationFn: (id: string) => request(`${BASE}/${id}/disable`, { method: "POST" }) as Promise<AdminBottleSizeRow>, onSettled: refresh }),
  };
}

/** One page of the price panel of a disabled size. Client-only like every admin read; `enabled` holds it back (for example without the price permission). */
export function useAdminBottleSizePrices(id: Ref<string>, params: Ref<{ scope: BottleSizePriceScope; page: number }>, enabled: Ref<boolean> = ref(true)) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_BOTTLE_SIZES_KEY, "prices", id.value, params.value.scope, params.value.page] as const),
    queryFn: () =>
      request(`${BASE}/${id.value}/prices`, { query: { scope: params.value.scope, page: params.value.page }, headers: { accept: "application/json" } }) as Promise<AdminBottleSizePricePanel>,
    placeholderData: keepPreviousData,
    enabled: computed(() => import.meta.client && enabled.value),
    retry: false,
  });
}

/** Saves a page of prices for the size, then refreshes the panel, the lists, and the product pages (they show the prices). */
export function useSaveBottleSizePrices(id: Ref<string>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (prices: Record<string, number>) => request(`${BASE}/${id.value}/prices`, { method: "PUT", body: { prices } }) as Promise<BottleSizePricesSaved>,
    onSettled: async () => {
      await Promise.all([queryClient.invalidateQueries({ queryKey: ADMIN_BOTTLE_SIZES_KEY }), queryClient.invalidateQueries({ queryKey: ADMIN_PRODUCTS_KEY })]);
    },
  });
}
