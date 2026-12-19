import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { AdminBlogArticlesList } from "~~/shared/schemas/admin-blog";
import type { AdminBlogArticlesUrlState } from "~~/shared/utils/admin-blog-list-url";
import { ADMIN_BLOG_ARTICLES_KEY, ADMIN_BLOG_CATEGORIES_KEY } from "./keys";

export { ADMIN_BLOG_ARTICLES_KEY };

const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;
const BASE = "/api/v1/admin/blog/articles";

export function useAdminBlogArticlesList(state: Ref<AdminBlogArticlesUrlState>) {
  return useQuery({
    queryKey: computed(
      () =>
        [
          ...ADMIN_BLOG_ARTICLES_KEY,
          "list",
          state.value.page,
          state.value.q ?? "",
          state.value.category ?? "",
          state.value.status,
        ] as const,
    ),
    queryFn: () =>
      request(BASE, {
        query: {
          page: state.value.page,
          ...(state.value.q ? { q: state.value.q } : {}),
          ...(state.value.category ? { category: state.value.category } : {}),
          ...(state.value.status !== "all" ? { status: state.value.status } : {}),
        },
        headers: { accept: "application/json" },
      }) as Promise<AdminBlogArticlesList>,
    placeholderData: keepPreviousData,
    enabled: import.meta.client,
    retry: false,
  });
}

export function useAdminBlogArticleListMutations() {
  const queryClient = useQueryClient();
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ADMIN_BLOG_ARTICLES_KEY }),
      queryClient.invalidateQueries({ queryKey: ADMIN_BLOG_CATEGORIES_KEY }),
    ]);
  };
  return {
    remove: useMutation({
      mutationFn: (id: string) => request(`${BASE}/${id}`, { method: "DELETE" }),
      onSuccess: refresh,
    }),
  };
}
