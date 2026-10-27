import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { AdminPromotionList, AdminPromotionRow, PromotionCreateBody } from "~~/shared/schemas/admin-promotions";

export const ADMIN_PROMOTIONS_KEY = ["admin", "promotions"] as const;

const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;
const BASE = "/api/v1/admin/promotions";

export function useAdminPromotionsList(page: Ref<number>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_PROMOTIONS_KEY, "list", page.value] as const),
    queryFn: () => request(BASE, { query: { page: page.value }, headers: { accept: "application/json" } }) as Promise<AdminPromotionList>,
    placeholderData: keepPreviousData,
    enabled: import.meta.client,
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
