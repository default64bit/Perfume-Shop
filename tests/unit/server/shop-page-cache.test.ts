// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createShopPageCache, planShopPage, toRenderedPage, type RenderedPage } from "../../../server/utils/shop-page-cache";

const ID_A = "0b7d1c52-3f1e-4c55-9a1e-6a7a2f0d9a01";
const ID_B = "1c8e2d63-4a2f-4d66-8b2f-7b8b3a1e0b02";

describe("planShopPage", () => {
  it("shared-caches the plain shop page under its own path, in both locales", () => {
    expect(planShopPage("/shop", {})).toEqual({ mode: "cached", key: "/shop", renderUrl: "/shop", robots: undefined });
    expect(planShopPage("/en/shop", {})).toEqual({ mode: "cached", key: "/en/shop", renderUrl: "/en/shop", robots: undefined });
    expect(planShopPage("/shop/", {})).toMatchObject({ key: "/shop" });
  });

  it("keys a facet-only state by its canonical query, so equivalent URLs share one entry", () => {
    const one = planShopPage("/en/shop", { gender: "women", brand: ID_A, utm_source: "x" });
    const two = planShopPage("/en/shop", { brand: ID_A, gender: "women" });
    expect(one).toEqual(two);
    expect(one).toMatchObject({ mode: "cached", key: `/en/shop?brand=${ID_A}&gender=women`, renderUrl: `/en/shop?brand=${ID_A}&gender=women`, robots: "noindex, follow" });
    expect(planShopPage("/shop", { brand: [ID_B, ID_A, ID_A], sort: "newest" })).toMatchObject({ key: `/shop?brand=${ID_A}&brand=${ID_B}` });
  });

  it("marks any URL that carries a query noindex,follow, even one whose parameters are all ignored, and renders it as the plain page", () => {
    expect(planShopPage("/shop", { utm_source: "x", page: "2" })).toEqual({ mode: "cached", key: "/shop", renderUrl: "/shop", robots: "noindex, follow" });
  });

  it("renders search, price and size states live, uncached", () => {
    for (const query of [{ q: "oud" }, { priceMin: "100000" }, { priceMax: "400000" }, { size: "50" }, { gender: "men", q: "rose" }]) {
      expect(planShopPage("/shop", query), JSON.stringify(query)).toEqual({ mode: "live", robots: "noindex, follow" });
    }
  });

  it("renders a state with more than 10 facet values live, and keeps exactly 10 cached", () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    expect(planShopPage("/shop", { brand: ids(10) })).toMatchObject({ mode: "cached" });
    expect(planShopPage("/shop", { brand: ids(11) })).toMatchObject({ mode: "live" });
  });

  it("treats an invalid uncacheable parameter as absent, so the state stays cached", () => {
    expect(planShopPage("/shop", { q: "   ", priceMin: "abc", size: "zero" })).toMatchObject({ mode: "cached", key: "/shop", robots: "noindex, follow" });
  });

  it("ignores every other path", () => {
    for (const path of ["/perfume/oud", "/shopping", "/shop/women", "/en", "/cart", "/api/v1/catalog/perfumes"]) expect(planShopPage(path, {}), path).toBeNull();
  });
});

const page = (body: string, over: Partial<RenderedPage> = {}): RenderedPage => ({ status: 200, headers: { "content-type": "text/html" }, body, ...over });

function setup(options: { ttlMs?: number; maxEntries?: number } = {}) {
  let now = 1_000_000;
  let calls: string[] = [];
  let respond: (url: string) => Promise<RenderedPage> = async (url) => page(`rendered ${url} #${calls.length}`);
  const cache = createShopPageCache({
    render: async (url) => {
      calls.push(url);
      return respond(url);
    },
    now: () => now,
    ttlMs: options.ttlMs ?? 60_000,
    maxEntries: options.maxEntries ?? 100,
  });
  return {
    cache,
    advance: (ms: number) => (now += ms),
    calls: () => calls,
    setRespond: (fn: typeof respond) => (respond = fn),
    reset: () => (calls = []),
  };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("shop page cache", () => {
  it("renders once per key and serves the entry while it is fresh", async () => {
    const { cache, calls, advance } = setup();
    const first = await cache.get("/shop", "/shop");
    expect(first.status).toBe("miss");
    advance(59_000);
    const second = await cache.get("/shop", "/shop");
    expect(second.status).toBe("hit");
    expect(second.page.body).toBe(first.page.body);
    expect(calls()).toEqual(["/shop"]);
  });

  it("keeps different keys apart", async () => {
    const { cache, calls } = setup();
    await cache.get("/shop", "/shop");
    await cache.get("/en/shop", "/en/shop");
    expect(calls()).toEqual(["/shop", "/en/shop"]);
  });

  it("shares one render between concurrent requests for the same key", async () => {
    const { cache, calls, setRespond } = setup();
    let release: (value: RenderedPage) => void = () => {};
    setRespond(() => new Promise((resolve) => (release = resolve)));
    const results = [cache.get("/shop", "/shop"), cache.get("/shop", "/shop"), cache.get("/shop", "/shop")];
    await settle();
    release(page("shared"));
    const settled = await Promise.all(results);
    expect(calls()).toHaveLength(1);
    expect(settled.map((r) => r.page.body)).toEqual(["shared", "shared", "shared"]);
  });

  it("serves a stale entry at once after the TTL and refreshes it in the background", async () => {
    const { cache, calls, advance, setRespond } = setup({ ttlMs: 60_000 });
    setRespond(async () => page("v1"));
    await cache.get("/shop", "/shop");
    advance(61_000);
    setRespond(async () => page("v2"));
    const stale = await cache.get("/shop", "/shop");
    expect(stale.status).toBe("stale");
    expect(stale.page.body).toBe("v1");
    await settle();
    expect(calls()).toHaveLength(2);
    const fresh = await cache.get("/shop", "/shop");
    expect(fresh.status).toBe("hit");
    expect(fresh.page.body).toBe("v2");
  });

  it("keeps serving the stale entry when the background refresh fails", async () => {
    const { cache, advance, setRespond } = setup();
    setRespond(async () => page("v1"));
    await cache.get("/shop", "/shop");
    advance(61_000);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    setRespond(async () => {
      throw new Error("render failed");
    });
    expect((await cache.get("/shop", "/shop")).page.body).toBe("v1");
    await settle();
    expect((await cache.get("/shop", "/shop")).page.body).toBe("v1");
    error.mockRestore();
  });

  it("never stores a non-200 response or a failure, and rethrows a failure on a miss", async () => {
    const { cache, calls, setRespond } = setup();
    setRespond(async () => page("gone", { status: 404 }));
    const notFound = await cache.get("/shop", "/shop");
    expect([notFound.status, notFound.page.status]).toEqual(["miss", 404]);
    await cache.get("/shop", "/shop");
    expect(calls()).toHaveLength(2);
    setRespond(async () => {
      throw new Error("boom");
    });
    await expect(cache.get("/shop", "/shop")).rejects.toThrow("boom");
    setRespond(async () => page("ok"));
    expect((await cache.get("/shop", "/shop")).page.body).toBe("ok");
  });

  it("is bounded: past the limit the least recently used entry is dropped", async () => {
    const { cache, calls, reset } = setup({ maxEntries: 2 });
    await cache.get("/a", "/a");
    await cache.get("/b", "/b");
    await cache.get("/a", "/a"); // touch a: b is now the oldest
    await cache.get("/c", "/c"); // evicts b
    expect(cache.size()).toBe(2);
    reset();
    await cache.get("/a", "/a");
    await cache.get("/c", "/c");
    expect(calls()).toEqual([]);
    await cache.get("/b", "/b");
    expect(calls()).toEqual(["/b"]);
  });
});

describe("toRenderedPage", () => {
  it("keeps the body, status and content headers, and drops per-request and per-visitor headers", async () => {
    const response = new Response("<html></html>", {
      status: 200,
      headers: {
        "content-type": "text/html;charset=utf-8",
        "content-security-policy": "default-src 'self'",
        "set-cookie": "session=abc",
        "x-request-id": "r-1",
        "cache-control": "private",
        etag: "W/1",
        "last-modified": "x",
        date: "d",
        "content-length": "13",
        "transfer-encoding": "chunked",
      },
    });
    const rendered = await toRenderedPage(response);
    expect(rendered.status).toBe(200);
    expect(rendered.body).toBe("<html></html>");
    expect(rendered.headers).toEqual({ "content-type": "text/html;charset=utf-8", "content-security-policy": "default-src 'self'" });
  });
});
