import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import type { Locale } from "~~/shared/constants/database-enums";
import type { PublicBlogArticlesResponse } from "~~/shared/schemas/blog-public";

export interface BlogArticlesParams {
  locale: Locale;
  category?: string;
  page: number;
}

export const blogArticlesKey = (params: BlogArticlesParams) =>
  ["blog", "articles", params.locale, params.category ?? "", params.page] as const;

/**
 * Public Blog listing & category query (.specs/blog/spec.md). Uses unconditional `onServerPrefetch`
 * so SSR and client hydration IDs stay identical on shared-cached SEO pages.
 */
export function useBlogArticles(params: Ref<BlogArticlesParams>) {
  const requestFetch = import.meta.server ? useRequestFetch() : null;

  const query = useQuery({
    queryKey: computed(() => blogArticlesKey(params.value)),
    queryFn: ({ queryKey }) => {
      const [, , locale, category, page] = queryKey;
      return (requestFetch ?? $fetch)<PublicBlogArticlesResponse>("/api/v1/public/blog/articles", {
        query: {
          locale,
          page,
          ...(category ? { category } : {}),
        },
        headers: { accept: "application/json" },
        retry: 0,
      });
    },
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  onServerPrefetch(async () => {
    try {
      await query.suspense();
    } catch {
      // Unknown category 404 or transient error is handled by the page.
    }
  });

  const statusCode = computed(
    () =>
      (query.error.value as { statusCode?: number; status?: number } | null)?.statusCode ??
      (query.error.value as { status?: number } | null)?.status,
  );

  return {
    query,
    data: computed(() => query.data.value ?? null),
    notFound: computed(() => statusCode.value === 404),
  };
}
