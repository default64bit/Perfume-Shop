import { defineEventHandler, getQuery, getRequestHeader, getRequestURL, setResponseHeader, setResponseStatus, type H3Event } from "h3";
import { BLOG_REDIRECT_CACHE_CONTROL } from "./blog-redirect";
import type { CacheStatus, RenderedPage } from "./shop-page-cache";

const SHARED_CACHE_CONTROL = "s-maxage=60, stale-while-revalidate";
const NOINDEX = "noindex, follow";

const LISTING_PATH = /^(\/en)?\/blog\/?$/;
const CATEGORY_PATH = /^(\/en)?\/blog\/category\/[^/]+\/?$/;
const ARTICLE_PATH = /^(\/en)?\/blog\/[^/]+\/?$/;

export interface BlogPagePlan {
  /** Normalized cache key (canonical path + valid `?page=N` for N >= 2 on listing/category pages). */
  key: string;
  /** Canonical URL rendered on a miss (unknown query params stripped). */
  renderUrl: string;
  /** Per-request `X-Robots-Tag` override when unknown/invalid query params are present. */
  robots: string | undefined;
}

const trimTrailingSlash = (pathname: string) => pathname.replace(/(.)\/+$/, "$1");

/**
 * Plans how a Blog storefront page request is served and keyed (`.specs/blog/spec.md`,
 * `.specs/seo-and-performance/spec.md`); returns null for non-blog paths.
 */
export function planBlogPage(pathname: string, rawQuery: Record<string, unknown>): BlogPagePlan | null {
  const cleanPath = trimTrailingSlash(pathname);
  const queryKeys = Object.keys(rawQuery);

  if (LISTING_PATH.test(cleanPath) || CATEGORY_PATH.test(cleanPath)) {
    const rawPage = rawQuery.page;
    const singlePage = typeof rawPage === "string" ? rawPage : Array.isArray(rawPage) && rawPage.length === 1 && typeof rawPage[0] === "string" ? rawPage[0] : undefined;
    const hasUnknownParam = queryKeys.some((key) => key !== "page");
    let validPage: number | null = null;
    let invalidPage = false;

    if (rawPage !== undefined) {
      if (singlePage && /^[1-9]\d*$/.test(singlePage)) {
        const parsed = Number(singlePage);
        if (Number.isSafeInteger(parsed) && parsed >= 1) validPage = parsed;
        else invalidPage = true;
      } else {
        invalidPage = true;
      }
    }

    const canonical = validPage && validPage >= 2 ? `${cleanPath}?page=${validPage}` : cleanPath;
    const robots = hasUnknownParam || invalidPage ? NOINDEX : undefined;
    return { key: canonical, renderUrl: canonical, robots };
  }

  if (ARTICLE_PATH.test(cleanPath)) {
    const robots = queryKeys.length > 0 ? NOINDEX : undefined;
    return { key: cleanPath, renderUrl: cleanPath, robots };
  }

  return null;
}

export interface BlogPageCacheOptions {
  render: (url: string) => Promise<RenderedPage>;
  now?: () => number;
  ttlMs?: number;
  maxEntries?: number;
}

interface Entry {
  page: RenderedPage;
  storedAt: number;
}

/**
 * Bounded in-process LRU cache for Blog pages (200 entries, 60 s TTL, caches 200 responses only,
 * supports immediate active eviction on admin Blog mutations via `clear()`).
 */
export function createBlogPageCache(options: BlogPageCacheOptions) {
  const { render } = options;
  const now = options.now ?? Date.now;
  const ttlMs = options.ttlMs ?? 60_000;
  const maxEntries = options.maxEntries ?? 200;
  const entries = new Map<string, Entry>();
  const pending = new Map<string, Promise<RenderedPage>>();
  let generation = 0;

  function store(key: string, page: RenderedPage, gen: number) {
    // Do not store an in-flight render that started before an eviction.
    if (gen !== generation) return;
    entries.delete(key);
    entries.set(key, { page, storedAt: now() });
    while (entries.size > maxEntries) entries.delete(entries.keys().next().value as string);
  }

  function renderOnce(key: string, url: string): Promise<RenderedPage> {
    const running = pending.get(key);
    if (running) return running;
    const gen = generation;
    const started = render(url)
      .then((page) => {
        if (page.status === 200) store(key, page, gen);
        return page;
      })
      .finally(() => pending.delete(key));
    pending.set(key, started);
    return started;
  }

  async function get(key: string, url: string): Promise<{ page: RenderedPage; status: CacheStatus }> {
    const entry = entries.get(key);
    if (!entry) return { page: await renderOnce(key, url), status: "miss" };
    entries.delete(key);
    entries.set(key, entry);
    if (now() - entry.storedAt < ttlMs) return { page: entry.page, status: "hit" };
    // Expired: evict and fetch fresh so an unpublished/deleted article never serves a stale 200.
    entries.delete(key);
    return { page: await renderOnce(key, url), status: "miss" };
  }

  function clear(): void {
    generation += 1;
    entries.clear();
  }

  return { get, clear, size: () => entries.size };
}

export function applyBlogPageRobots(event: H3Event): void {
  const robots = event.context.blogPageRobots;
  if (typeof robots === "string") setResponseHeader(event, "x-robots-tag", robots);
}

export interface BlogPageMiddlewareOptions {
  cache: ReturnType<typeof createBlogPageCache>;
  internalHeader: string;
  token: string;
}

export function createBlogPageMiddleware({ cache, internalHeader, token }: BlogPageMiddlewareOptions) {
  return defineEventHandler(async (event) => {
    if (event.method !== "GET" && event.method !== "HEAD") return;
    const plan = planBlogPage(getRequestURL(event).pathname, getQuery(event));
    if (!plan) return;
    if (getRequestHeader(event, internalHeader) === token) return;

    if (plan.robots) {
      event.context.blogPageRobots = plan.robots;
      setResponseHeader(event, "x-robots-tag", plan.robots);
    }

    const { page, status } = await cache.get(plan.key, plan.renderUrl);
    for (const [name, value] of Object.entries(page.headers)) {
      if (name === "x-robots-tag" && plan.robots) continue;
      setResponseHeader(event, name, value);
    }
    const cacheControl =
      page.status === 200
        ? SHARED_CACHE_CONTROL
        : page.status === 301
          ? BLOG_REDIRECT_CACHE_CONTROL
          : "no-store";
    setResponseHeader(event, "cache-control", cacheControl);
    setResponseHeader(event, "x-blog-cache", status);
    setResponseStatus(event, page.status);
    return page.body;
  });
}
