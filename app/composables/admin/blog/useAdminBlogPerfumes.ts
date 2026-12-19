import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import type { AdminBlogPerfumePickerItem } from "~~/shared/schemas/admin-blog";

const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/** The Blog-scoped Perfume picker search (`GET /api/v1/admin/blog/perfumes?q=`), authorized by `manage-blog` alone. */
export function useAdminBlogPerfumeSearch(q: Ref<string>, enabled: Ref<boolean>) {
  return useQuery({
    queryKey: computed(() => ["admin", "blog", "perfumes", q.value] as const),
    queryFn: () => request("/api/v1/admin/blog/perfumes", { query: q.value ? { q: q.value } : {}, headers: { accept: "application/json" } }) as Promise<{ items: AdminBlogPerfumePickerItem[] }>,
    placeholderData: keepPreviousData,
    enabled: computed(() => import.meta.client && enabled.value),
    retry: false,
  });
}
