import { shopPageAlternates } from "~~/shared/utils/route-rules";

/**
 * The catalog page's indexing signals (seo-and-performance "Shop catalog indexing, canonical and
 * hreflang"). Only the plain `/shop` and `/en/shop` are indexable and carry the reciprocal
 * `hreflang` pair; any URL that carries a query string is `noindex,follow`. The canonical (the plain
 * page of the same locale) comes from the SEO module, which already drops the query string. The
 * cached HTML of a state is rendered from its canonical URL, so these tags depend on that state only.
 */
export function useShopSeo() {
  const route = useRoute();
  const site = useSiteConfig();
  const hasQuery = computed(() => Object.keys(route.query).length > 0);
  useSeoMeta({ robots: () => (hasQuery.value ? "noindex, follow" : undefined) });
  useHead({
    link: () =>
      shopPageAlternates(route.path, route.query, site.url ?? "").map(({ hreflang, href }) => ({ rel: "alternate", hreflang, href })),
  });
}
