import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { AdminPromotionDetail, AdminPromotionList, AdminPromotionRow, PromotionCreateRequest, PromotionSaveRequest } from "~~/shared/schemas/admin-promotions";

export const ADMIN_PROMOTIONS_KEY = ["admin", "promotions"] as const;

const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;
const BASE = "/api/v1/admin/promotions";

export function useAdminPromotionsList(state: Ref<{ page: number; q?: string; status?: string }>, active: Ref<boolean> = ref(true)) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_PROMOTIONS_KEY, "list", state.value.page, state.value.q ?? "", state.value.status ?? ""] as const),
    queryFn: () => request(BASE, {
      query: { page: state.value.page, q: state.value.q, status: state.value.status },
      headers: { accept: "application/json" },
    }) as Promise<AdminPromotionList>,
    placeholderData: keepPreviousData,
    enabled: computed(() => import.meta.client && active.value),
    retry: false,
  });
}

export function usePromotionMutations() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ADMIN_PROMOTIONS_KEY });
  return {
    create: useMutation({
      mutationFn: (body: PromotionCreateRequest) => request(BASE, { method: "POST", body }) as Promise<AdminPromotionRow>,
      onSuccess: refresh,
    }),
    save: useMutation({
      mutationFn: ({ id, body }: { id: string; body: PromotionSaveRequest }) => request(`${BASE}/${id}`, { method: "PUT", body }) as Promise<AdminPromotionRow>,
      onSuccess: refresh,
    }),
    setEnabled: useMutation({
      mutationFn: ({ id, enabled, expectedUpdatedAt }: { id: string; enabled: boolean; expectedUpdatedAt: string }) =>
        request(`${BASE}/${id}/${enabled ? "enable" : "disable"}`, { method: "POST", body: { expectedUpdatedAt } }) as Promise<AdminPromotionRow>,
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: ({ id }: { id: string }) => request(`${BASE}/${id}`, { method: "DELETE" }),
      onSuccess: refresh,
    }),
  };
}

/** Reads one Promotion for the edit dialog. It is never served from the cache: the update timestamp must be the current one. */
export function usePromotionDetailLoader() {
  const queryClient = useQueryClient();
  return (id: string) =>
    queryClient.fetchQuery({
      queryKey: [...ADMIN_PROMOTIONS_KEY, "detail", id] as const,
      queryFn: () => request(`${BASE}/${id}`, { headers: { accept: "application/json" } }) as Promise<AdminPromotionDetail>,
      staleTime: 0,
      gcTime: 0,
      retry: false,
    });
}
