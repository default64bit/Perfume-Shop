import { useQuery } from "@tanstack/vue-query";
import type { Locale } from "~~/shared/constants/database-enums";
import type { PublicBlogArticleDetail } from "~~/shared/schemas/blog-public";

export const blogArticleKey = (slug: string, locale: Locale) => ["blog", "article", locale, slug] as const;

/**
 * Public Blog Article detail query (.specs/blog/spec.md). Uses unconditional `onServerPrefetch` so
 * SSR HTML and client hydration IDs stay identical on shared-cached SEO pages.
 */
export function useBlogArticle(slug: Ref<string>, locale: Ref<Locale>) {
  const requestFetch = import.meta.server ? useRequestFetch() : null;

  const query = useQuery({
    queryKey: computed(() => blogArticleKey(slug.value, locale.value)),
    queryFn: ({ queryKey }) => {
      const [, , lang, articleSlug] = queryKey;
      return (requestFetch ?? $fetch)<PublicBlogArticleDetail>(
        `/api/v1/public/blog/articles/${encodeURIComponent(articleSlug)}`,
        {
          query: { locale: lang },
          headers: { accept: "application/json" },
          retry: 0,
        },
      );
    },
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  onServerPrefetch(async () => {
    try {
      await query.suspense();
    } catch {
      // The page converts a 404 into the storefront 404 and any other failure into InlineRetry.
    }
  });

  const statusCode = computed(
    () =>
      (query.error.value as { statusCode?: number; status?: number } | null)?.statusCode ??
      (query.error.value as { status?: number } | null)?.status,
  );

  return {
    query,
    article: computed(() => query.data.value ?? null),
    notFound: computed(() => statusCode.value === 404),
  };
}
