/**
 * Rendering and cache rules (ADR-0023). One typed table per page class, expanded into the
 * unprefixed (Persian) and `/en/` (English) rule by `buildRouteRules`, so a rule can never
 * exist without its mirror. This module must stay dependency-free: `nuxt.config.ts` imports it.
 */

export const ROUTE_LOCALE_PREFIXES = ["", "/en"] as const;

export const PRIVATE_CACHE_CONTROL = "private, no-store";
/** A public catalog response that must not be stored by any cache (unbounded query values). */
export const NO_STORE_CACHE_CONTROL = "no-store";
export const PUBLIC_API_CACHE_CONTROL = "public, s-maxage=60, stale-while-revalidate=300";

/** SEO pages are shared-cached for this many seconds (Nitro `swr`). */
export const SEO_SWR_SECONDS = 60;

export interface PageRule {
  name: string;
  /** Unprefixed path; `/path/**` also covers `/path` itself. */
  path: string;
  /**
   * The page is shared-cached by its own layer in front of the renderer (the shop catalog's bounded,
   * state-keyed cache) instead of Nitro's `swr`, whose key is a hash of the full URL.
   */
  ownCache?: boolean;
}

/** Server-rendered, shared-cached, identical bytes for every visitor. */
export const SEO_PAGES: readonly PageRule[] = [
  { name: "landing", path: "/" },
  { name: "about", path: "/about" },
  { name: "contact", path: "/contact" },
  { name: "policy", path: "/policies/**" },
  { name: "shop", path: "/shop/**", ownCache: true },
  { name: "perfume", path: "/perfume/**" },
  { name: "blog", path: "/blog/**", ownCache: true },
];

/** Server-rendered per request, never cached, never indexed. */
export const PRIVATE_PAGES: readonly PageRule[] = [
  { name: "cart", path: "/cart" },
  { name: "checkout", path: "/checkout/**" },
  // One parent page; Account, Addresses, Wallet, Orders and Favorites are nested under it.
  { name: "profile", path: "/profile/**" },
  { name: "sign-in", path: "/sign-in" },
  { name: "admin", path: "/admin/**" },
];

/** `/api/v1` responses on this list may be shared-cached; every other one is private. */
export const PUBLIC_API_ALLOWLIST: readonly string[] = [
  "/api/v1/public/site-info",
  "/api/v1/public/about",
  "/api/v1/public/checkout-settings",
  "/api/v1/catalog/menu",
  "/api/v1/public/landing",
  "/api/v1/catalog/popular",
  // The shop catalog (shop-page spec). The list handler downgrades itself to `no-store` for
  // requests carrying `q`, `priceMin`, `priceMax`, `size` or `promotion` (see `shopApiCacheControl`).
  "/api/v1/catalog/perfumes",
  "/api/v1/catalog/filter-options",
  "/api/v1/public/blog/articles",
];

/**
 * Public reads addressed by a path segment: `*` matches exactly one non-empty segment. The perfume
 * detail is `/api/v1/catalog/perfumes/{slug}` and its verified reviews are
 * `/api/v1/catalog/perfumes/{slug}/reviews`; nothing else below the slug is public here.
 */
export const PUBLIC_API_PATTERN_RULES: readonly string[] = [
  "/api/v1/catalog/perfumes/*",
  "/api/v1/catalog/perfumes/*/reviews",
  "/api/v1/public/blog/articles/*",
];

/** Always private, even if a handler forgets to say so. */
export const PRIVATE_API_PATTERNS: readonly string[] = ["/api/_auth/**", "/api/v1/auth/**"];

export interface RouteRule {
  ssr?: boolean;
  swr?: number;
  cache?: false;
  headers?: Record<string, string>;
}

/** Every concrete path a page rule covers, for one locale prefix. */
export function pathsForPrefix(path: string, prefix: string): string[] {
  const full = path === "/" ? prefix || "/" : `${prefix}${path}`;
  if (full.endsWith("/**")) return [full.slice(0, -3), full];
  return [full];
}

const SEO_RULE: RouteRule = { ssr: true, swr: SEO_SWR_SECONDS };
const OWN_CACHE_RULE: RouteRule = { ssr: true };

const PRIVATE_RULE: RouteRule = {
  ssr: true,
  cache: false,
  headers: {
    "cache-control": PRIVATE_CACHE_CONTROL,
    "x-robots-tag": "noindex",
  },
};

const PRIVATE_API_RULE: RouteRule = {
  cache: false,
  headers: { "cache-control": PRIVATE_CACHE_CONTROL },
};

const PUBLIC_API_RULE: RouteRule = {
  headers: { "cache-control": PUBLIC_API_CACHE_CONTROL },
};

export function buildRouteRules(): Record<string, RouteRule> {
  const rules: Record<string, RouteRule> = {};
  for (const prefix of ROUTE_LOCALE_PREFIXES) {
    for (const page of SEO_PAGES) {
      for (const path of pathsForPrefix(page.path, prefix)) rules[path] = { ...(page.ownCache ? OWN_CACHE_RULE : SEO_RULE) };
    }
    for (const page of PRIVATE_PAGES) {
      for (const path of pathsForPrefix(page.path, prefix)) {
        rules[path] = { ...PRIVATE_RULE, headers: { ...PRIVATE_RULE.headers } };
      }
    }
  }
  rules["/api/v1/**"] = { ...PRIVATE_API_RULE, headers: { ...PRIVATE_API_RULE.headers } };
  for (const pattern of PRIVATE_API_PATTERNS) {
    rules[pattern] = { ...PRIVATE_API_RULE, headers: { ...PRIVATE_API_RULE.headers } };
  }
  for (const path of [...PUBLIC_API_ALLOWLIST, ...PUBLIC_API_PATTERN_RULES]) {
    rules[path] = { headers: { ...PUBLIC_API_RULE.headers } };
  }
  return rules;
}

/** A shared-cached `/shop` page may carry at most this many facet values in total (cache cardinality). */
export const SHOP_CACHEABLE_MAX_FACET_VALUES = 10;

/** The parts of a parsed `/shop` state the cacheability decision reads (kept structural: this module has no imports). */
export interface ShopCacheFacts {
  q?: string;
  priceMin?: number;
  priceMax?: number;
  size?: number;
  /** A Promotion id: an unbounded value, and whether it is live changes with the clock. */
  promotion?: string;
  brand?: readonly unknown[];
  note?: readonly unknown[];
  occasion?: readonly unknown[];
  gender?: readonly unknown[];
  temperature?: readonly unknown[];
}

/**
 * Whether a `/shop` state may be shared-cached (seo-and-performance "Shop server rendering and
 * shared-cache key"): only facet parameters, `available` and `sort` are cacheable, so `q`, price
 * bounds, `size` and `promotion` (unbounded values), or more than ten facet values in total, are rendered per
 * request and answered `no-store`.
 */
export function isShopStateSharedCacheable(state: ShopCacheFacts): boolean {
  if (state.q || state.priceMin !== undefined || state.priceMax !== undefined || state.size !== undefined || state.promotion) return false;
  const facetValues = [state.brand, state.note, state.occasion, state.gender, state.temperature].reduce<number>((sum, group) => sum + (group?.length ?? 0), 0);
  return facetValues <= SHOP_CACHEABLE_MAX_FACET_VALUES;
}

function matchesApiPattern(pathname: string, pattern: string): boolean {
  const have = pathname.split("/");
  const want = pattern.split("/");
  return have.length === want.length && want.every((segment, index) => (segment === "*" ? have[index] !== "" : segment === have[index]));
}

function isAllowlistedPublicApi(path: string): boolean {
  return PUBLIC_API_ALLOWLIST.includes(path) || PUBLIC_API_PATTERN_RULES.some((pattern) => matchesApiPattern(path, pattern));
}

/** Cache-Control a `/api/v1` response must carry, or null when the path is not under `/api/v1`. */
export function apiCacheControlFor(path: string): string | null {
  const pathname = path.split(/[?#]/, 1)[0] ?? "";
  if (pathname !== "/api/v1" && !pathname.startsWith("/api/v1/")) return null;
  return isAllowlistedPublicApi(pathname) ? PUBLIC_API_CACHE_CONTROL : PRIVATE_CACHE_CONTROL;
}

function matchesPage(pathname: string, page: PageRule, prefix: string): boolean {
  return pathsForPrefix(page.path, prefix).some((candidate) => {
    if (candidate.endsWith("/**")) {
      const base = candidate.slice(0, -3);
      return pathname === base || pathname.startsWith(`${base}/`);
    }
    return pathname === candidate;
  });
}

/** Whether a request path is a shared-cached SEO page in either locale. */
export function isSharedCachedPagePath(path: string): boolean {
  const pathname = (path.split(/[?#]/, 1)[0] ?? "").replace(/(.)\/+$/, "$1");
  return ROUTE_LOCALE_PREFIXES.some((prefix) =>
    SEO_PAGES.some((page) => matchesPage(pathname, page, prefix)),
  );
}

/** Whether a request path is a private (uncached, per-visitor) page in either locale. */
export function isPrivatePagePath(path: string): boolean {
  const pathname = (path.split(/[?#]/, 1)[0] ?? "").replace(/(.)\/+$/, "$1");
  return ROUTE_LOCALE_PREFIXES.some((prefix) =>
    PRIVATE_PAGES.some((page) => matchesPage(pathname, page, prefix)),
  );
}

/**
 * Cache-Control for a catalog list response: public like the rest of the allowlist, but `no-store`
 * when the request carries `q`, `priceMin`, `priceMax` or `size` (values with unbounded cardinality).
 * The route rule sets the public header; the list handler calls this and overrides it per request.
 */
export function shopApiCacheControl(state: ShopCacheFacts): string {
  const unbounded = state.q || state.priceMin !== undefined || state.priceMax !== undefined || state.size !== undefined || state.promotion;
  return unbounded ? NO_STORE_CACHE_CONTROL : PUBLIC_API_CACHE_CONTROL;
}

const SHOP_PATHS = new Set(["/shop", "/en/shop"]);
const trimTrailingSlash = (pathname: string): string => pathname.replace(/(.)\/+$/, "$1");

/** The shared-cache key of a `/shop` page: its path (no trailing slash, locale kept) plus the canonical query. */
export function shopPageCacheKey(pathname: string, canonicalQuery: string): string {
  const path = trimTrailingSlash(pathname);
  return canonicalQuery ? `${path}?${canonicalQuery}` : path;
}

/**
 * Robots and canonical for the catalog page (seo-and-performance "Shop catalog indexing, canonical
 * and hreflang"): only the plain page is indexable; any URL carrying a query string, even an unknown
 * parameter, is `noindex,follow` with the plain page in the same locale as its canonical. Returns
 * null for any path that is not the catalog page.
 */
export function shopPageSeo(pathname: string, rawQuery: Record<string, unknown>): { robots: "index,follow" | "noindex,follow"; canonical: string } | null {
  const path = trimTrailingSlash(pathname);
  if (!SHOP_PATHS.has(path)) return null;
  return { robots: Object.keys(rawQuery).length === 0 ? "index,follow" : "noindex,follow", canonical: path };
}

/** The two plain catalog pages and the `hreflang` (the i18n locales' language tags) each answers to. */
const SHOP_HREFLANGS = [
  { hreflang: "fa-IR", path: "/shop" },
  { hreflang: "en", path: "/en/shop" },
] as const;

/**
 * The `hreflang` alternates for the catalog page: the reciprocal Persian and English pair plus
 * `x-default` (the Persian page), only on the plain pages. A URL that carries a query is not
 * indexable and so declares none; any other path has none either. `origin` is the site origin.
 */
export function shopPageAlternates(
  pathname: string,
  rawQuery: Record<string, unknown>,
  origin: string,
): { hreflang: string; href: string }[] {
  const seo = shopPageSeo(pathname, rawQuery);
  if (!seo || seo.robots !== "index,follow") return [];
  const base = origin.replace(/\/+$/, "");
  const pair = SHOP_HREFLANGS.map(({ hreflang, path }) => ({ hreflang, href: `${base}${path}` }));
  return [...pair, { hreflang: "x-default", href: pair[0]!.href }];
}
