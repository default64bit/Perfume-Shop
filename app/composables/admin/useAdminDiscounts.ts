import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { AdminDiscountList, AdminDiscountRow, DiscountCreateBody, DiscountSaveBody } from "~~/shared/schemas/admin-discounts";
import { buildDiscountListUrlQuery, type DiscountListState } from "~~/shared/utils/discount-list-url";

export const ADMIN_DISCOUNTS_KEY = ["admin", "discounts"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;
const BASE = "/api/v1/admin/discounts";

export function useAdminDiscountsList(state: Ref<DiscountListState>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_DISCOUNTS_KEY, "list", JSON.stringify(buildDiscountListUrlQuery(state.value))] as const),
    queryFn: () => request(BASE, { query: buildDiscountListUrlQuery(state.value), headers: { accept: "application/json" } }) as Promise<AdminDiscountList>,
    placeholderData: keepPreviousData,
    // Client-only: a server-side run has no session cookie, so its 401 would flip the session-ended
    // dialog on in the server-rendered state. The page shows its loading skeleton until hydration.
    enabled: import.meta.client,
    retry: false,
  });
}

/** Create, save, enable, disable and delete; every success refreshes the lists. Errors surface to the caller (the dialog or the page). */
export function useDiscountMutations() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ADMIN_DISCOUNTS_KEY });
  return {
    create: useMutation({ mutationFn: (body: DiscountCreateBody) => request(BASE, { method: "POST", body }) as Promise<AdminDiscountRow>, onSuccess: refresh }),
    save: useMutation({
      mutationFn: ({ id, body }: { id: string; body: DiscountSaveBody }) => request(`${BASE}/${id}`, { method: "PUT", body }) as Promise<AdminDiscountRow>,
      onSuccess: refresh,
    }),
    setEnabled: useMutation({
      mutationFn: ({ id, enabled, expectedUpdatedAt }: { id: string; enabled: boolean; expectedUpdatedAt: string }) =>
        request(`${BASE}/${id}/${enabled ? "enable" : "disable"}`, { method: "POST", body: { expectedUpdatedAt } }) as Promise<AdminDiscountRow>,
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: ({ id, expectedUpdatedAt }: { id: string; expectedUpdatedAt: string }) => request(`${BASE}/${id}`, { method: "DELETE", query: { expectedUpdatedAt } }),
      onSuccess: refresh,
    }),
  };
}
