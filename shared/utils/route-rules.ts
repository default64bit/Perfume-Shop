/**
 * Rendering and cache rules (ADR-0023). One typed table per page class, expanded into the
 * unprefixed (Persian) and `/en/` (English) rule by `buildRouteRules`, so a rule can never
 * exist without its mirror. This module must stay dependency-free: `nuxt.config.ts` imports it.
 */

export const ROUTE_LOCALE_PREFIXES = ["", "/en"] as const;

export const PRIVATE_CACHE_CONTROL = "private, no-store";
export const PUBLIC_API_CACHE_CONTROL = "public, s-maxage=60, stale-while-revalidate=300";

/** SEO pages are shared-cached for this many seconds (Nitro `swr`). */
export const SEO_SWR_SECONDS = 60;

export interface PageRule {
  name: string;
  /** Unprefixed path; `/path/**` also covers `/path` itself. */
  path: string;
}

/** Server-rendered, shared-cached, identical bytes for every visitor. */
export const SEO_PAGES: readonly PageRule[] = [
  { name: "landing", path: "/" },
  { name: "about", path: "/about" },
  { name: "policy", path: "/policies/**" },
  { name: "shop", path: "/shop/**" },
  { name: "perfume", path: "/perfume/**" },
];

/** Server-rendered per request, never cached, never indexed. */
export const PRIVATE_PAGES: readonly PageRule[] = [
  { name: "cart", path: "/cart" },
  { name: "checkout", path: "/checkout/**" },
  { name: "profile", path: "/profile/**" },
  { name: "wallet", path: "/wallet/**" },
  { name: "orders", path: "/orders/**" },
  { name: "sign-in", path: "/sign-in" },
  { name: "admin", path: "/admin/**" },
];

/** `/api/v1` responses on this list may be shared-cached; every other one is private. */
export const PUBLIC_API_ALLOWLIST: readonly string[] = [
  "/api/v1/public/site-info",
  "/api/v1/catalog/menu",
  "/api/v1/public/landing",
  "/api/v1/catalog/popular",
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
      for (const path of pathsForPrefix(page.path, prefix)) rules[path] = { ...SEO_RULE };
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
  for (const path of PUBLIC_API_ALLOWLIST) {
    rules[path] = { headers: { ...PUBLIC_API_RULE.headers } };
  }
  return rules;
}

function isAllowlistedPublicApi(path: string): boolean {
  return PUBLIC_API_ALLOWLIST.includes(path);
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
