import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { AdminBrandList, AdminBrandRow, BrandRequest } from "~~/shared/schemas/admin-brands";

export const ADMIN_BRANDS_KEY = ["admin", "brands"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;
const BASE = "/api/v1/admin/brands";

export function useAdminBrandsList(params: Ref<{ page: number; q: string }>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_BRANDS_KEY, "list", params.value.page, params.value.q] as const),
    queryFn: () =>
      request(BASE, { query: { page: params.value.page, ...(params.value.q ? { q: params.value.q } : {}) }, headers: { accept: "application/json" } }) as Promise<AdminBrandList>,
    placeholderData: keepPreviousData,
    // Client-only: a server-side run has no session cookie, so its 401 would flip the session-ended
    // dialog on in the server-rendered state. The page shows its loading skeleton until hydration.
    enabled: import.meta.client,
    retry: false,
  });
}

/** Create, update and delete; every success refreshes the brand lists. Errors surface to the caller (dialog or page). */
export function useBrandMutations() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ADMIN_BRANDS_KEY });
  return {
    create: useMutation({ mutationFn: (input: BrandRequest) => request(BASE, { method: "POST", body: input }) as Promise<AdminBrandRow>, onSuccess: refresh }),
    update: useMutation({
      mutationFn: ({ id, input }: { id: string; input: BrandRequest }) => request(`${BASE}/${id}`, { method: "PATCH", body: input }) as Promise<AdminBrandRow>,
      onSuccess: refresh,
    }),
    remove: useMutation({ mutationFn: (id: string) => request(`${BASE}/${id}`, { method: "DELETE" }), onSuccess: refresh }),
  };
}
