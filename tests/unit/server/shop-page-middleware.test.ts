// @vitest-environment node
import { createApp, defineEventHandler, setResponseHeader, toWebHandler } from "h3";
import { describe, expect, it } from "vitest";
import { createShopPageCache, type RenderedPage } from "../../../server/utils/shop-page-cache";
import { applyShopPageRobots, createShopPageMiddleware } from "../../../server/utils/shop-page-middleware";

const ID_A = "0b7d1c52-3f1e-4c55-9a1e-6a7a2f0d9a01";
const TOKEN = "secret-token";

function setup(respond: (url: string) => RenderedPage = (url) => ({ status: 200, headers: { "content-type": "text/html;charset=utf-8", "content-security-policy": "default-src 'self'" }, body: `page ${url}` })) {
  const renders: string[] = [];
  const cache = createShopPageCache({
    render: async (url) => {
      renders.push(url);
      return respond(url);
    },
  });
  // Like the Nitro `beforeResponse` hook: runs after the renderer and after any module that also writes the header.
  const app = createApp({ onBeforeResponse: (event) => applyShopPageRobots(event) });
  app.use(createShopPageMiddleware({ cache, internalHeader: "x-shop-page-render", token: TOKEN }));
  app.use(defineEventHandler((event) => {
    // A stand-in for the robots module, which writes its own X-Robots-Tag after this middleware.
    if (event.path.startsWith("/shop")) setResponseHeader(event, "x-robots-tag", "index, follow, max-image-preview:large");
  }));
  // What the normal renderer would answer for anything the middleware lets through.
  app.use(defineEventHandler(() => "renderer"));
  const web = toWebHandler(app);
  return { renders, get: (path: string, init: RequestInit = {}) => web(new Request(`http://x${path}`, init)) };
}

describe("shop page middleware", () => {
  it("serves the plain shop page from the cache: a miss, then a hit, with the content headers and shared-cache control", async () => {
    const { get, renders } = setup();
    const first = await get("/shop");
    expect(first.status).toBe(200);
    expect(await first.text()).toBe("page /shop");
    expect(first.headers.get("x-shop-cache")).toBe("miss");
    expect(first.headers.get("cache-control")).toBe("s-maxage=60, stale-while-revalidate");
    expect(first.headers.get("content-type")).toBe("text/html;charset=utf-8");
    expect(first.headers.get("content-security-policy")).toBe("default-src 'self'");
    expect(first.headers.get("x-robots-tag")).toBeNull();
    const second = await get("/shop");
    expect(second.headers.get("x-shop-cache")).toBe("hit");
    expect(renders).toEqual(["/shop"]);
  });

  it("gives two equivalent facet URLs one cache entry, rendering the canonical URL", async () => {
    const { get, renders } = setup();
    const one = await get(`/en/shop?gender=women&brand=${ID_A}&utm_source=x`);
    const two = await get(`/en/shop?brand=${ID_A}&gender=women`);
    expect(one.headers.get("x-shop-cache")).toBe("miss");
    expect(two.headers.get("x-shop-cache")).toBe("hit");
    expect(renders).toEqual([`/en/shop?brand=${ID_A}&gender=women`]);
    expect(await two.text()).toBe(`page /en/shop?brand=${ID_A}&gender=women`);
  });

  it("marks every request that carries a query noindex,follow per request, even when it shares the plain page's entry", async () => {
    const { get, renders } = setup();
    const plain = await get("/shop");
    const junk = await get("/shop?utm_source=x");
    const facet = await get("/shop?gender=men");
    expect(plain.headers.get("x-robots-tag")).toBeNull();
    expect(junk.headers.get("x-robots-tag")).toBe("noindex, follow");
    expect(junk.headers.get("x-shop-cache")).toBe("hit");
    expect(facet.headers.get("x-robots-tag")).toBe("noindex, follow");
    expect(renders).toEqual(["/shop", "/shop?gender=men"]);
  });

  it("lets search, price and size requests through to the normal renderer, answered no-store, never cached", async () => {
    const { get, renders } = setup();
    for (const qs of ["?q=oud", "?priceMin=100000", "?priceMax=9", "?size=50", "?gender=men&q=rose"]) {
      const res = await get(`/shop${qs}`);
      expect(await res.text(), qs).toBe("renderer");
      expect(res.headers.get("cache-control"), qs).toBe("no-store");
      expect(res.headers.get("x-shop-cache"), qs).toBe("bypass");
      expect(res.headers.get("x-robots-tag"), qs).toBe("noindex, follow");
    }
    expect(renders).toEqual([]);
  });

  it("leaves every other path and method alone", async () => {
    const { get, renders } = setup();
    for (const path of ["/", "/perfume/oud", "/shopping", "/shop/women", "/cart"]) {
      const res = await get(path);
      expect(await res.text(), path).toBe("renderer");
      expect(res.headers.get("x-shop-cache"), path).toBeNull();
    }
    expect(await (await get("/shop", { method: "POST" })).text()).toBe("renderer");
    expect(renders).toEqual([]);
  });

  it("passes the cache's own internal render through to the renderer instead of recursing", async () => {
    const { get, renders } = setup();
    const res = await get("/shop", { headers: { "x-shop-page-render": TOKEN } });
    expect(await res.text()).toBe("renderer");
    expect(renders).toEqual([]);
    // A client that guesses the header name without the token gets the normal cached page.
    expect(await (await get("/shop", { headers: { "x-shop-page-render": "guess" } })).text()).toBe("page /shop");
  });

  it("answers a failing render with its status, uncacheable, and does not store it", async () => {
    let status = 500;
    const { get, renders } = setup((url) => ({ status, headers: { "content-type": "text/html" }, body: `error ${url}` }));
    const failed = await get("/shop");
    expect(failed.status).toBe(500);
    expect(failed.headers.get("cache-control")).toBe("no-store");
    status = 200;
    expect((await get("/shop")).status).toBe(200);
    expect(renders).toHaveLength(2);
  });

  it("answers a HEAD request with the headers and no body", async () => {
    const { get } = setup();
    const res = await get("/shop", { method: "HEAD" });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-shop-cache")).toBe("miss");
    expect(await res.text()).toBe("");
  });

  it("treats a trailing slash like the plain page", async () => {
    const { get, renders } = setup();
    await get("/shop/");
    await get("/shop");
    expect(renders).toEqual(["/shop"]);
  });
});
