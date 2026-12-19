import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type {
  AdminBlogCategoriesList,
  AdminBlogCategoryInput,
  AdminBlogCategoryRow,
} from "~~/shared/schemas/admin-blog";
import { ADMIN_BLOG_ARTICLES_KEY, ADMIN_BLOG_CATEGORIES_KEY } from "./keys";

export { ADMIN_BLOG_CATEGORIES_KEY };

const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;
const BASE = "/api/v1/admin/blog/categories";

export function useAdminBlogCategoriesList(params: Ref<{ page: number; q?: string }>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_BLOG_CATEGORIES_KEY, "list", params.value.page, params.value.q ?? ""] as const),
    queryFn: () =>
      request(BASE, {
        query: { page: params.value.page, ...(params.value.q ? { q: params.value.q } : {}) },
        headers: { accept: "application/json" },
      }) as Promise<AdminBlogCategoriesList>,
    placeholderData: keepPreviousData,
    enabled: import.meta.client,
    retry: false,
  });
}

/** Fetches all categories (walking pages if > 20) for the Articles tab's category filter dropdown. */
export function useAdminBlogCategoryOptions() {
  return useQuery({
    queryKey: [...ADMIN_BLOG_CATEGORIES_KEY, "options"] as const,
    queryFn: async (): Promise<AdminBlogCategoryRow[]> => {
      const items: AdminBlogCategoryRow[] = [];
      let page = 1;
      while (true) {
        const res = (await request(BASE, {
          query: { page },
          headers: { accept: "application/json" },
        })) as AdminBlogCategoriesList;
        items.push(...res.items);
        if (items.length >= res.total || res.items.length === 0) break;
        page += 1;
      }
      return items;
    },
    enabled: import.meta.client,
    retry: false,
  });
}

export function useAdminBlogCategoryMutations() {
  const queryClient = useQueryClient();
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ADMIN_BLOG_CATEGORIES_KEY }),
      queryClient.invalidateQueries({ queryKey: ADMIN_BLOG_ARTICLES_KEY }),
    ]);
  };
  return {
    create: useMutation({
      mutationFn: (input: AdminBlogCategoryInput) =>
        request(BASE, { method: "POST", body: input }) as Promise<AdminBlogCategoryRow>,
      onSuccess: refresh,
    }),
    update: useMutation({
      mutationFn: ({ id, input }: { id: string; input: AdminBlogCategoryInput }) =>
        request(`${BASE}/${id}`, { method: "PATCH", body: input }) as Promise<AdminBlogCategoryRow>,
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (id: string) => request(`${BASE}/${id}`, { method: "DELETE" }),
      onSuccess: refresh,
    }),
  };
}
