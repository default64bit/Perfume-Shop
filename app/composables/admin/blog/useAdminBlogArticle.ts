import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { AdminBlogArticleDetail } from "~~/shared/schemas/admin-blog";
import { ADMIN_BLOG_ARTICLES_KEY, ADMIN_BLOG_CATEGORIES_KEY } from "./keys";

const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;
const BASE = "/api/v1/admin/blog/articles";

export const adminBlogArticleKey = (id: string) => [...ADMIN_BLOG_ARTICLES_KEY, "document", id] as const;

/** The full Article for the editor. Client-only, and never refetched behind the admin's back: the page owns its form state. */
export function useAdminBlogArticle(id: Ref<string | null>) {
  return useQuery({
    queryKey: computed(() => adminBlogArticleKey(id.value ?? "new")),
    queryFn: () => request(`${BASE}/${id.value}`, { headers: { accept: "application/json" } }) as Promise<AdminBlogArticleDetail>,
    enabled: computed(() => import.meta.client && Boolean(id.value)),
    retry: false,
    refetchOnMount: false,
    staleTime: Infinity,
  });
}

/** The fields the create and save endpoints take (`shared/schemas/admin-blog.ts`); `updatedAt` rides along on a save. */
export type AdminBlogArticlePayload = Record<string, unknown>;

/** Create, save, publish, unpublish; every success stores the returned document. Errors surface to the caller. */
export function useAdminBlogArticleMutations() {
  const queryClient = useQueryClient();
  const stored = (article: AdminBlogArticleDetail) => {
    queryClient.setQueryData(adminBlogArticleKey(article.id), article);
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: [...ADMIN_BLOG_ARTICLES_KEY, "list"] }),
      queryClient.invalidateQueries({ queryKey: ADMIN_BLOG_CATEGORIES_KEY }),
    ]);
  };
  return {
    create: useMutation({
      mutationFn: (body: AdminBlogArticlePayload) => request(BASE, { method: "POST", body }) as Promise<AdminBlogArticleDetail>,
      onSuccess: stored,
    }),
    save: useMutation({
      mutationFn: ({ id, body }: { id: string; body: AdminBlogArticlePayload }) => request(`${BASE}/${id}`, { method: "PATCH", body }) as Promise<AdminBlogArticleDetail>,
      onSuccess: stored,
    }),
    publish: useMutation({
      mutationFn: ({ id, locale, updatedAt }: { id: string; locale: "fa" | "en"; updatedAt: string }) =>
        request(`${BASE}/${id}/publish`, { method: "POST", body: { locale, updatedAt } }) as Promise<AdminBlogArticleDetail>,
      onSuccess: stored,
    }),
    unpublish: useMutation({
      mutationFn: ({ id, locale, updatedAt }: { id: string; locale: "fa" | "en"; updatedAt: string }) =>
        request(`${BASE}/${id}/unpublish`, { method: "POST", body: { locale, updatedAt } }) as Promise<AdminBlogArticleDetail>,
      onSuccess: stored,
    }),
  };
}
