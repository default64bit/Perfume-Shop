import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { AdminPromotionList, AdminPromotionRow, PromotionCreateBody } from "~~/shared/schemas/admin-promotions";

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
      mutationFn: (body: PromotionCreateBody) => request(BASE, { method: "POST", body }) as Promise<AdminPromotionRow>,
      onSuccess: refresh,
    }),
  };
}
