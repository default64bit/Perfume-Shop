import { normalizeShopQuery } from "../../shared/utils/shop-url";
import { shopPageCacheKey, shopPageSeo } from "../../shared/utils/route-rules";

/**
 * The shared page cache for the shop catalog (seo-and-performance "Shop server rendering and
 * shared-cache key"). Nitro's own `swr` rule keys a page by the hash of its full URL and cannot be
 * given a key function or a bypass, so an unbounded stream of search, price and junk-parameter URLs
 * would each become a stored page. Here the key is the canonical state, only bounded states are
 * cached, and the store is a small LRU.
 */

export type ShopPagePlan =
  /** Rendered by the normal renderer on every request, answered `no-store`. */
  | { mode: "live"; robots: string }
  /** Served from the cache under `key`; a miss renders `renderUrl` (the canonical URL, not the raw one). */
  | { mode: "cached"; key: string; renderUrl: string; robots: string | undefined };

const NOINDEX = "noindex, follow";

/**
 * How a request for a shop page is served; null for any other path. A request that carries any
 * query string (even one whose parameters are all ignored) is `noindex,follow`; it is still served
 * from the cache entry of its canonical state, so the robots header is per request, never cached.
 */
export function planShopPage(pathname: string, rawQuery: Record<string, unknown>): ShopPagePlan | null {
  const seo = shopPageSeo(pathname, rawQuery);
  if (!seo) return null;
  const robots = seo.robots === "noindex,follow" ? NOINDEX : undefined;
  const normalized = normalizeShopQuery(rawQuery);
  if (!normalized.cacheable) return { mode: "live", robots: NOINDEX };
  const key = shopPageCacheKey(pathname, normalized.cacheKey);
  return { mode: "cached", key, renderUrl: key, robots };
}

export interface RenderedPage {
  status: number;
  headers: Record<string, string>;
  body: string;
}

/** Headers that belong to one request or one visitor, or that the serving layer sets itself. */
const DROPPED_HEADERS = new Set([
  "set-cookie",
  "x-request-id",
  "cache-control",
  "etag",
  "last-modified",
  "date",
  "content-length",
  "content-encoding",
  "transfer-encoding",
  "connection",
  "keep-alive",
]);

/** Keeps the body, the status and the content-describing headers of a rendered response. */
export async function toRenderedPage(response: Response): Promise<RenderedPage> {
  const headers: Record<string, string> = {};
  response.headers.forEach((value, name) => {
    if (!DROPPED_HEADERS.has(name.toLowerCase())) headers[name.toLowerCase()] = value;
  });
  return { status: response.status, headers, body: await response.text() };
}

export interface ShopPageCacheOptions {
  /** Renders the given canonical URL as an anonymous visitor (no cookies or other visitor headers). */
  render: (url: string) => Promise<RenderedPage>;
  now?: () => number;
  /** How long an entry is fresh. Afterwards it is still served once, while a background render replaces it. */
  ttlMs?: number;
  maxEntries?: number;
}

export type CacheStatus = "hit" | "stale" | "miss";

interface Entry {
  page: RenderedPage;
  storedAt: number;
}

export function createShopPageCache(options: ShopPageCacheOptions) {
  const { render } = options;
  const now = options.now ?? Date.now;
  const ttlMs = options.ttlMs ?? 60_000;
  const maxEntries = options.maxEntries ?? 200;
  // Map keeps insertion order: the first key is the least recently used.
  const entries = new Map<string, Entry>();
  const pending = new Map<string, Promise<RenderedPage>>();

  function store(key: string, page: RenderedPage) {
    entries.delete(key);
    entries.set(key, { page, storedAt: now() });
    while (entries.size > maxEntries) entries.delete(entries.keys().next().value as string);
  }

  /** One render per key at a time; only a 200 is stored. */
  function renderOnce(key: string, url: string): Promise<RenderedPage> {
    const running = pending.get(key);
    if (running) return running;
    const started = render(url)
      .then((page) => {
        if (page.status === 200) store(key, page);
        return page;
      })
      .finally(() => pending.delete(key));
    pending.set(key, started);
    return started;
  }

  async function get(key: string, url: string): Promise<{ page: RenderedPage; status: CacheStatus }> {
    const entry = entries.get(key);
    if (!entry) return { page: await renderOnce(key, url), status: "miss" };
    // Recently used: move to the end.
    entries.delete(key);
    entries.set(key, entry);
    if (now() - entry.storedAt < ttlMs) return { page: entry.page, status: "hit" };
    renderOnce(key, url).catch((error: unknown) => console.error("[shop-page-cache] background render failed", error));
    return { page: entry.page, status: "stale" };
  }

  return { get, size: () => entries.size };
}
