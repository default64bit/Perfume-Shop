// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  PRIVATE_CACHE_CONTROL,
  PRIVATE_PAGES,
  PUBLIC_API_ALLOWLIST,
  PUBLIC_API_CACHE_CONTROL,
  ROUTE_LOCALE_PREFIXES,
  SEO_PAGES,
  apiCacheControlFor,
  buildRouteRules,
  isSharedCachedPagePath,
  pathsForPrefix,
} from "~~/shared/utils/route-rules";

const rules = buildRouteRules();

describe("route rules", () => {
  it("covers every page type in both locales", () => {
    for (const page of [...SEO_PAGES, ...PRIVATE_PAGES]) {
      for (const prefix of ROUTE_LOCALE_PREFIXES) {
        for (const path of pathsForPrefix(page.path, prefix)) {
          expect(rules[path], `${page.name} ${path}`).toBeDefined();
        }
      }
    }
  });

  it("mirrors every unprefixed page rule under /en with an identical rule", () => {
    const unprefixed = Object.keys(rules).filter(
      (path) => !path.startsWith("/api") && !path.startsWith("/en"),
    );
    expect(unprefixed.length).toBeGreaterThan(0);
    for (const path of unprefixed) {
      const mirror = path === "/" ? "/en" : `/en${path}`;
      expect(rules[mirror], `${path} lacks ${mirror}`).toEqual(rules[path]);
    }
  });

  it("server-renders and shared-caches SEO pages without per-visitor variation", () => {
    for (const page of SEO_PAGES) {
      for (const prefix of ROUTE_LOCALE_PREFIXES) {
        for (const path of pathsForPrefix(page.path, prefix)) {
          const rule = rules[path]!;
          expect(rule.ssr).toBe(true);
          expect(rule.swr).toBeGreaterThan(0);
          expect(rule.headers).toBeUndefined();
          expect(JSON.stringify(rule).toLowerCase()).not.toContain("cookie");
        }
      }
    }
  });

  it("serves private pages uncached, private and noindex", () => {
    for (const page of PRIVATE_PAGES) {
      for (const prefix of ROUTE_LOCALE_PREFIXES) {
        for (const path of pathsForPrefix(page.path, prefix)) {
          const rule = rules[path]!;
          expect(rule.ssr).toBe(true);
          expect(rule.cache).toBe(false);
          expect(rule.swr).toBeUndefined();
          expect(rule.headers).toEqual({
            "cache-control": PRIVATE_CACHE_CONTROL,
            "x-robots-tag": "noindex",
          });
        }
      }
    }
  });

  it("makes /api/v1 private by default with an explicit public allowlist", () => {
    expect(rules["/api/v1/**"]?.headers?.["cache-control"]).toBe(PRIVATE_CACHE_CONTROL);
    expect(rules["/api/_auth/**"]?.headers?.["cache-control"]).toBe(PRIVATE_CACHE_CONTROL);
    expect(rules["/api/v1/auth/**"]?.headers?.["cache-control"]).toBe(PRIVATE_CACHE_CONTROL);
    for (const path of PUBLIC_API_ALLOWLIST) {
      expect(rules[path]?.headers?.["cache-control"]).toBe(PUBLIC_API_CACHE_CONTROL);
    }
    expect(PUBLIC_API_CACHE_CONTROL).toBe("public, s-maxage=60, stale-while-revalidate=300");
  });
});

describe("apiCacheControlFor", () => {
  it("is private for unlisted and auth paths", () => {
    expect(apiCacheControlFor("/api/v1/orders")).toBe(PRIVATE_CACHE_CONTROL);
    expect(apiCacheControlFor("/api/v1/auth/session")).toBe(PRIVATE_CACHE_CONTROL);
    expect(apiCacheControlFor("/api/v1/public/site-info/extra")).toBe(PRIVATE_CACHE_CONTROL);
  });

  it("is public only for allowlisted reads", () => {
    expect(apiCacheControlFor("/api/v1/public/site-info?x=1")).toBe(PUBLIC_API_CACHE_CONTROL);
    expect(apiCacheControlFor("/api/v1/catalog/menu")).toBe(PUBLIC_API_CACHE_CONTROL);
  });

  it("shares the landing feed publicly and nothing beside it", () => {
    expect(apiCacheControlFor("/api/v1/public/landing")).toBe(PUBLIC_API_CACHE_CONTROL);
    expect(apiCacheControlFor("/api/v1/public/landing/extra")).toBe(PRIVATE_CACHE_CONTROL);
    expect(rules["/api/v1/public/landing"]?.headers).toEqual({ "cache-control": PUBLIC_API_CACHE_CONTROL });
  });

  it("shares the Popular tab feed publicly and nothing beside it", () => {
    expect(apiCacheControlFor("/api/v1/catalog/popular?gender=men")).toBe(PUBLIC_API_CACHE_CONTROL);
    expect(apiCacheControlFor("/api/v1/catalog/popular/extra")).toBe(PRIVATE_CACHE_CONTROL);
    expect(rules["/api/v1/catalog/popular"]?.headers).toEqual({ "cache-control": PUBLIC_API_CACHE_CONTROL });
  });

  it("ignores non-v1 paths", () => {
    expect(apiCacheControlFor("/api/health/live")).toBeNull();
    expect(apiCacheControlFor("/api/v10/x")).toBeNull();
  });
});

describe("isSharedCachedPagePath", () => {
  it.each([
    "/", "/en", "/en/", "/about", "/en/about", "/shop", "/shop/", "/en/shop",
    "/perfume/oud-royal", "/en/perfume/oud-royal", "/policies/privacy",
  ])("%s is shared-cached", (path) => {
    expect(isSharedCachedPagePath(path)).toBe(true);
  });

  it.each(["/cart", "/en/cart", "/admin", "/en/admin/x", "/profile", "/api/v1/x", "/shopping"])(
    "%s is not",
    (path) => {
      expect(isSharedCachedPagePath(path)).toBe(false);
    },
  );
});
