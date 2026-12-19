/**
 * Process-local eviction hook for the storefront Blog page cache (`.specs/blog/spec.md`,
 * `.specs/admin-blog/spec.md`). The bounded LRU middleware (`41.blog-page-cache.ts`) registers its
 * `clear()` callback here; every admin Blog Article or Category mutation calls `evictBlogPageCache()`
 * after commit so unpublished, renamed, or deleted Articles never serve stale cached 200 HTML.
 */
const evictors = new Set<() => void>();

export function registerBlogPageCacheEvictor(evictor: () => void): () => void {
  evictors.add(evictor);
  return () => {
    evictors.delete(evictor);
  };
}

export function evictBlogPageCache(): void {
  for (const evictor of evictors) evictor();
}
