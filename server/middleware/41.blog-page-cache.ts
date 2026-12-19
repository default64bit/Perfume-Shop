import { randomUUID } from "node:crypto";
import { createBlogPageCache, createBlogPageMiddleware } from "../utils/blog-page-cache";
import { evictBlogPageCache, registerBlogPageCacheEvictor } from "../utils/blog-page-cache-eviction";
import { toRenderedPage } from "../utils/shop-page-cache";

// Bounded shared page cache for `/blog/**` and `/en/blog/**` (200 entries, 60 s TTL, 200 responses only).
// Admin Blog mutations call `evictBlogPageCache()` so unpublishing, renaming, or deleting immediately clears cached HTML.
const INTERNAL_HEADER = "x-blog-page-render";
const token = randomUUID();

const cache = createBlogPageCache({
  render: async (url) => toRenderedPage(await useNitroApp().localFetch(url, { headers: { [INTERNAL_HEADER]: token, accept: "text/html" } })),
});

registerBlogPageCacheEvictor(() => cache.clear());

export { evictBlogPageCache };
export default createBlogPageMiddleware({ cache, internalHeader: INTERNAL_HEADER, token });
