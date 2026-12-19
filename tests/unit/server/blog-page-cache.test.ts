// @vitest-environment node
import { createApp, toWebHandler } from "h3";
import { describe, expect, it, vi } from "vitest";
import {
  applyBlogPageRobots,
  createBlogPageCache,
  createBlogPageMiddleware,
  planBlogPage,
} from "../../../server/utils/blog-page-cache";
import { BLOG_REDIRECT_CACHE_CONTROL } from "../../../server/utils/blog-redirect";

describe("planBlogPage", () => {
  it("normalizes listing and category keys and flags unknown/invalid query params as noindex", () => {
    expect(planBlogPage("/blog", {})).toEqual({ key: "/blog", renderUrl: "/blog", robots: undefined });
    expect(planBlogPage("/en/blog/", { page: "1" })).toEqual({ key: "/en/blog", renderUrl: "/en/blog", robots: undefined });
    expect(planBlogPage("/blog", { page: "2" })).toEqual({ key: "/blog?page=2", renderUrl: "/blog?page=2", robots: undefined });
    expect(planBlogPage("/blog", { page: "2", utm_source: "x" })).toEqual({
      key: "/blog?page=2",
      renderUrl: "/blog?page=2",
      robots: "noindex, follow",
    });
    expect(planBlogPage("/blog/category/guides", { page: "0" })).toEqual({
      key: "/blog/category/guides",
      renderUrl: "/blog/category/guides",
      robots: "noindex, follow",
    });
  });

  it("strips all query params on article pages and sets noindex when any query param is present", () => {
    expect(planBlogPage("/blog/winter-guide", {})).toEqual({ key: "/blog/winter-guide", renderUrl: "/blog/winter-guide", robots: undefined });
    expect(planBlogPage("/en/blog/winter-guide", { ref: "social" })).toEqual({
      key: "/en/blog/winter-guide",
      renderUrl: "/en/blog/winter-guide",
      robots: "noindex, follow",
    });
  });

  it("ignores non-blog paths", () => {
    expect(planBlogPage("/shop", {})).toBeNull();
    expect(planBlogPage("/admin/blog", {})).toBeNull();
  });
});

describe("createBlogPageCache and middleware", () => {
  it("caches 200 responses only, respects LRU capacity, evicts immediately on clear(), and preserves 301 Cache-Control", async () => {
    let time = 1_000;
    let status = 200;
    const render = vi.fn(async (url: string) => ({
      status,
      headers: status === 301 ? { location: "/blog/new-slug" } : { "content-type": "text/html" },
      body: `<html>${url}:${status}</html>`,
    }));

    const cache = createBlogPageCache({ render, now: () => time, ttlMs: 60_000, maxEntries: 2 });
    const app = createApp();
    app.use(createBlogPageMiddleware({ cache, internalHeader: "x-blog-page-render", token: "secret" }));
    const web = toWebHandler(app);

    // First request -> miss, cached
    const r1 = await web(new Request("http://x/blog/guide"));
    expect(r1.status).toBe(200);
    expect(r1.headers.get("x-blog-cache")).toBe("miss");
    expect(cache.size()).toBe(1);

    // Second request with unknown query param -> shares cached HTML, sets per-request X-Robots-Tag
    const r2 = await web(new Request("http://x/blog/guide?utm_source=x"));
    expect(r2.status).toBe(200);
    expect(r2.headers.get("x-blog-cache")).toBe("hit");
    expect(r2.headers.get("x-robots-tag")).toBe("noindex, follow");
    expect(render).toHaveBeenCalledTimes(1);

    // Active eviction (e.g. admin unpublish) -> next request immediately renders 404 (never stale 200!)
    status = 404;
    cache.clear();
    expect(cache.size()).toBe(0);
    const r3 = await web(new Request("http://x/blog/guide"));
    expect(r3.status).toBe(404);
    expect(r3.headers.get("cache-control")).toBe("no-store");
    expect(cache.size()).toBe(0);

    // 301 redirect is never stored in LRU and keeps Cache-Control: public, max-age=300
    status = 301;
    const r4 = await web(new Request("http://x/blog/old-guide"));
    expect(r4.status).toBe(301);
    expect(r4.headers.get("location")).toBe("/blog/new-slug");
    expect(r4.headers.get("cache-control")).toBe(BLOG_REDIRECT_CACHE_CONTROL);
    expect(cache.size()).toBe(0);

    // TTL expiry drops entry and re-renders fresh
    status = 200;
    await web(new Request("http://x/blog/a"));
    await web(new Request("http://x/blog/b"));
    await web(new Request("http://x/blog/c")); // evicts /blog/a (maxEntries: 2)
    expect(cache.size()).toBe(2);
    time += 61_000;
    const r5 = await web(new Request("http://x/blog/c"));
    expect(r5.headers.get("x-blog-cache")).toBe("miss");
  });

  it("applies robots header in beforeResponse hook helper when set on event context", () => {
    const headers: Record<string, string> = {};
    const fakeEvent = {
      context: { blogPageRobots: "noindex, follow" },
      node: {
        res: {
          setHeader: (name: string, value: string) => {
            headers[name.toLowerCase()] = value;
          },
          getHeader: (name: string) => headers[name.toLowerCase()],
        },
      },
    } as never;
    applyBlogPageRobots(fakeEvent);
    expect(headers["x-robots-tag"]).toBe("noindex, follow");
  });
});
