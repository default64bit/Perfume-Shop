import { defineEventHandler, getQuery, getRequestHeader, getRequestURL, setResponseHeader, setResponseStatus, type H3Event } from "h3";
import { planShopPage, type createShopPageCache } from "./shop-page-cache";

/** What Nitro's `swr` rule answered for a shared-cached page, kept so shared caches behave as before. */
const SHARED_CACHE_CONTROL = "s-maxage=60, stale-while-revalidate";

/**
 * The robots decision for the request, applied once the response is complete. The SEO module writes
 * its own `X-Robots-Tag` on every page, after this middleware when the request is passed through to
 * the renderer, so the header is written again from the `beforeResponse` hook.
 */
export function applyShopPageRobots(event: H3Event): void {
  const robots = event.context.shopPageRobots;
  if (typeof robots === "string") setResponseHeader(event, "x-robots-tag", robots);
}

export interface ShopPageMiddlewareOptions {
  cache: ReturnType<typeof createShopPageCache>;
  /** The request header the cache's own render carries, and its per-process secret value. */
  internalHeader: string;
  token: string;
}

/**
 * Serves `/shop` and `/en/shop` (seo-and-performance "Shop server rendering and shared-cache key"):
 * a cacheable state is answered from the cache entry of its canonical state; a search, price or size
 * state is let through to the normal renderer and answered `no-store`; every URL that carries a
 * query string is `noindex,follow` (set per request, never stored). Any other request is left alone.
 * The cache's own render is recognised by the secret header and passed through, so it never recurses.
 */
export function createShopPageMiddleware({ cache, internalHeader, token }: ShopPageMiddlewareOptions) {
  return defineEventHandler(async (event) => {
    if (event.method !== "GET" && event.method !== "HEAD") return;
    const plan = planShopPage(getRequestURL(event).pathname, getQuery(event));
    if (!plan) return;
    if (getRequestHeader(event, internalHeader) === token) return;

    if (plan.robots) {
      event.context.shopPageRobots = plan.robots;
      setResponseHeader(event, "x-robots-tag", plan.robots);
    }
    if (plan.mode === "live") {
      setResponseHeader(event, "cache-control", "no-store");
      setResponseHeader(event, "x-shop-cache", "bypass");
      return;
    }

    const { page, status } = await cache.get(plan.key, plan.renderUrl);
    for (const [name, value] of Object.entries(page.headers)) {
      // The per-request robots header wins over the one stored with the page.
      if (name === "x-robots-tag" && plan.robots) continue;
      setResponseHeader(event, name, value);
    }
    setResponseHeader(event, "cache-control", page.status === 200 ? SHARED_CACHE_CONTROL : "no-store");
    setResponseHeader(event, "x-shop-cache", status);
    setResponseStatus(event, page.status);
    return page.body;
  });
}
