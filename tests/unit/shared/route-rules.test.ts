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
  NO_STORE_CACHE_CONTROL,
  PUBLIC_API_PATTERN_RULES,
  SHOP_CACHEABLE_MAX_FACET_VALUES,
  shopApiCacheControl,
  shopPageAlternates,
  shopPageCacheKey,
  shopPageSeo,
  isShopStateSharedCacheable,
  isPrivatePagePath,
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
          if (page.ownCache) expect(rule.swr, `${page.name} is cached by its own layer`).toBeUndefined();
          else expect(rule.swr).toBeGreaterThan(0);
          expect(rule.headers).toBeUndefined();
          expect(JSON.stringify(rule).toLowerCase()).not.toContain("cookie");
        }
      }
    }
  });

  it("leaves the shop and blog pages to their own bounded caches: Nitro's URL-hash key would store every query variant or stale 200s", () => {
    const shop = SEO_PAGES.find((page) => page.name === "shop");
    const blog = SEO_PAGES.find((page) => page.name === "blog");
    expect(shop?.ownCache).toBe(true);
    expect(blog?.ownCache).toBe(true);
    for (const path of ["/shop", "/shop/**", "/en/shop", "/en/shop/**", "/blog", "/blog/**", "/en/blog", "/en/blog/**"]) {
      expect(rules[path]).toEqual({ ssr: true });
    }
    for (const page of SEO_PAGES.filter((entry) => entry.name !== "shop" && entry.name !== "blog")) expect(page.ownCache).toBeFalsy();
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
    expect(apiCacheControlFor("/api/v1/public/about")).toBe(PUBLIC_API_CACHE_CONTROL);
    expect(apiCacheControlFor("/api/v1/admin/shop-content/about")).toBe(PRIVATE_CACHE_CONTROL);
    expect(apiCacheControlFor("/api/v1/catalog/menu")).toBe(PUBLIC_API_CACHE_CONTROL);
    expect(apiCacheControlFor("/api/v1/public/blog/articles")).toBe(PUBLIC_API_CACHE_CONTROL);
    expect(apiCacheControlFor("/api/v1/public/blog/articles/winter-guide")).toBe(PUBLIC_API_CACHE_CONTROL);
    expect(apiCacheControlFor("/api/v1/admin/blog/articles")).toBe(PRIVATE_CACHE_CONTROL);
  });

  it("keeps the Contact form endpoints private: the token and the submit are never shared-cached", () => {
    expect(apiCacheControlFor("/api/v1/public/contact/token")).toBe(PRIVATE_CACHE_CONTROL);
    expect(apiCacheControlFor("/api/v1/public/contact")).toBe(PRIVATE_CACHE_CONTROL);
    expect(PUBLIC_API_ALLOWLIST).not.toContain("/api/v1/public/contact");
    expect(PUBLIC_API_ALLOWLIST).not.toContain("/api/v1/public/contact/token");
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
    "/", "/en", "/en/", "/about", "/en/about", "/contact", "/en/contact", "/shop", "/shop/", "/en/shop",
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

describe("isShopStateSharedCacheable", () => {
  it("accepts the plain shop page and facet-only states", () => {
    expect(isShopStateSharedCacheable({})).toBe(true);
    expect(isShopStateSharedCacheable({ brand: ["a"], gender: ["women"], temperature: [], note: [], occasion: [] })).toBe(true);
  });

  it("rejects search, price and size states", () => {
    expect(isShopStateSharedCacheable({ q: "oud" })).toBe(false);
    expect(isShopStateSharedCacheable({ priceMin: 0 })).toBe(false);
    expect(isShopStateSharedCacheable({ priceMax: 1 })).toBe(false);
    expect(isShopStateSharedCacheable({ size: 50 })).toBe(false);
    expect(isShopStateSharedCacheable({ promotion: "0b7d1c52-3f1e-4c55-9a1e-6a7a2f0d9a01" })).toBe(false);
  });

  it("allows at most the facet-value limit in total", () => {
    expect(SHOP_CACHEABLE_MAX_FACET_VALUES).toBe(10);
    const values = (n: number) => Array.from({ length: n }, (_, i) => String(i));
    expect(isShopStateSharedCacheable({ brand: values(10) })).toBe(true);
    expect(isShopStateSharedCacheable({ brand: values(5), note: values(5), gender: ["women"] })).toBe(false);
  });
});

describe("catalog list, filter options and perfume detail are public reads", () => {
  it("allowlists the list and the filter options exactly", () => {
    for (const path of ["/api/v1/catalog/perfumes", "/api/v1/catalog/filter-options"]) {
      expect(PUBLIC_API_ALLOWLIST).toContain(path);
      expect(apiCacheControlFor(`${path}?x=1`)).toBe(PUBLIC_API_CACHE_CONTROL);
      expect(rules[path]?.headers).toEqual({ "cache-control": PUBLIC_API_CACHE_CONTROL });
    }
    expect(apiCacheControlFor("/api/v1/catalog/filter-options/extra")).toBe(PRIVATE_CACHE_CONTROL);
  });

  it("shares the perfume detail and its reviews publicly and nothing else below it", () => {
    expect(apiCacheControlFor("/api/v1/catalog/perfumes/oud-royal")).toBe(PUBLIC_API_CACHE_CONTROL);
    expect(apiCacheControlFor("/api/v1/catalog/perfumes/oud-royal?x=1")).toBe(PUBLIC_API_CACHE_CONTROL);
    expect(apiCacheControlFor("/api/v1/catalog/perfumes/oud-royal/reviews")).toBe(PUBLIC_API_CACHE_CONTROL);
    expect(apiCacheControlFor("/api/v1/catalog/perfumes/oud-royal/reviews?cursor=abc")).toBe(PUBLIC_API_CACHE_CONTROL);
    expect(apiCacheControlFor("/api/v1/catalog/perfumes/oud-royal/other")).toBe(PRIVATE_CACHE_CONTROL);
    expect(apiCacheControlFor("/api/v1/catalog/perfumes/oud-royal/reviews/extra")).toBe(PRIVATE_CACHE_CONTROL);
    expect(apiCacheControlFor("/api/v1/catalog/perfumes/a/b/c")).toBe(PRIVATE_CACHE_CONTROL);
    for (const rule of PUBLIC_API_PATTERN_RULES) {
      expect(rules[rule]?.headers).toEqual({ "cache-control": PUBLIC_API_CACHE_CONTROL });
    }
  });

  it("downgrades a list response to no-store when the request carries q, price or size", () => {
    expect(NO_STORE_CACHE_CONTROL).toBe("no-store");
    expect(shopApiCacheControl({})).toBe(PUBLIC_API_CACHE_CONTROL);
    expect(shopApiCacheControl({ brand: ["a"], gender: ["women"] })).toBe(PUBLIC_API_CACHE_CONTROL);
    expect(shopApiCacheControl({ q: "oud" })).toBe(NO_STORE_CACHE_CONTROL);
    expect(shopApiCacheControl({ priceMin: 0 })).toBe(NO_STORE_CACHE_CONTROL);
    expect(shopApiCacheControl({ priceMax: 10 })).toBe(NO_STORE_CACHE_CONTROL);
    expect(shopApiCacheControl({ size: 50 })).toBe(NO_STORE_CACHE_CONTROL);
  });
});

describe("shopPageCacheKey", () => {
  it("joins the normalized path and the canonical query, ignoring a trailing slash", () => {
    expect(shopPageCacheKey("/shop", "")).toBe("/shop");
    expect(shopPageCacheKey("/shop/", "gender=women")).toBe("/shop?gender=women");
    expect(shopPageCacheKey("/en/shop", "brand=x&sort=oldest")).toBe("/en/shop?brand=x&sort=oldest");
  });

  it("keeps the two locales apart", () => {
    expect(shopPageCacheKey("/shop", "gender=men")).not.toBe(shopPageCacheKey("/en/shop", "gender=men"));
  });
});

describe("shopPageSeo with a Promotion filter", () => {
  it("stays out of the index and names the plain shop as canonical", () => {
    expect(shopPageSeo("/shop", { promotion: "0b7d1c52-3f1e-4c55-9a1e-6a7a2f0d9a01" })).toEqual({ robots: "noindex,follow", canonical: "/shop" });
    expect(shopPageSeo("/en/shop", { promotion: "x", brand: "y" })).toEqual({ robots: "noindex,follow", canonical: "/en/shop" });
  });
});

describe("shopPageSeo", () => {
  it("indexes only the plain catalog page and canonicalizes to itself", () => {
    expect(shopPageSeo("/shop", {})).toEqual({ robots: "index,follow", canonical: "/shop" });
    expect(shopPageSeo("/en/shop/", {})).toEqual({ robots: "index,follow", canonical: "/en/shop" });
  });

  it("marks any URL carrying a query as noindex,follow with the plain page as canonical", () => {
    expect(shopPageSeo("/shop", { brand: "x", sort: "cheapest" })).toEqual({ robots: "noindex,follow", canonical: "/shop" });
    expect(shopPageSeo("/en/shop", { q: "oud" })).toEqual({ robots: "noindex,follow", canonical: "/en/shop" });
  });

  it("treats an unknown parameter as a query too", () => {
    expect(shopPageSeo("/shop", { utm_source: "x" })).toEqual({ robots: "noindex,follow", canonical: "/shop" });
  });

  it("answers null for anything that is not the catalog page", () => {
    expect(shopPageSeo("/perfume/oud-royal", {})).toBeNull();
    expect(shopPageSeo("/shopping", {})).toBeNull();
    expect(shopPageSeo("/shop/women", {})).toBeNull();
  });
});

describe("shopPageAlternates", () => {
  const origin = "https://shop.example";

  it("declares the reciprocal Persian and English pair, and x-default, on both plain catalog pages", () => {
    const expected = [
      { hreflang: "fa-IR", href: "https://shop.example/shop" },
      { hreflang: "en", href: "https://shop.example/en/shop" },
      { hreflang: "x-default", href: "https://shop.example/shop" },
    ];
    expect(shopPageAlternates("/shop", {}, origin)).toEqual(expected);
    expect(shopPageAlternates("/en/shop/", {}, origin)).toEqual(expected);
  });

  it("declares none on a URL that carries a query, and none off the catalog page", () => {
    expect(shopPageAlternates("/shop", { gender: "women" }, origin)).toEqual([]);
    expect(shopPageAlternates("/en/shop", { utm_source: "x" }, origin)).toEqual([]);
    expect(shopPageAlternates("/perfume/oud", {}, origin)).toEqual([]);
  });

  it("tolerates a trailing slash on the origin", () => {
    expect(shopPageAlternates("/shop", {}, "https://shop.example/")[0]).toEqual({ hreflang: "fa-IR", href: "https://shop.example/shop" });
  });
});

describe("profile pages", () => {
  const profilePaths = ["/profile", "/profile/addresses", "/profile/wallet", "/profile/favorites", "/profile/orders"];

  it.each(profilePaths.flatMap((path) => [path, `/en${path}`, `${path}/`]))("%s is private, uncached and noindex", (path) => {
    expect(isPrivatePagePath(path)).toBe(true);
    expect(isSharedCachedPagePath(path)).toBe(false);
  });

  it("covers /profile/** and its /en/ mirror with the private page rule", () => {
    for (const key of ["/profile", "/profile/**", "/en/profile", "/en/profile/**"]) {
      expect(rules[key], key).toMatchObject({
        ssr: true,
        cache: false,
        headers: { "cache-control": PRIVATE_CACHE_CONTROL, "x-robots-tag": "noindex" },
      });
    }
  });

  it("has no stale /wallet or /orders page rules in either locale", () => {
    for (const key of ["/wallet", "/wallet/**", "/orders", "/orders/**", "/en/wallet", "/en/wallet/**", "/en/orders", "/en/orders/**"]) {
      expect(rules[key], key).toBeUndefined();
    }
    expect(PRIVATE_PAGES.map((page) => page.path)).not.toContain("/wallet/**");
    expect(PRIVATE_PAGES.map((page) => page.path)).not.toContain("/orders/**");
  });

  it("does not treat lookalike paths as profile pages", () => {
    for (const path of ["/profile-x", "/profiles", "/wallet", "/en/orders/5"]) expect(isPrivatePagePath(path), path).toBe(false);
  });
});

