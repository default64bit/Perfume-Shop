import { randomUUID } from "node:crypto";
import { expect, test } from "./support/test";

// Runs against any server (no seeded data needed): the shop pages render an empty catalog just as
// well. The cache assertions use ids no brand has, so each test owns its cache entries.

const NO_STORE = "no-store";

test.describe("shop page cache", () => {
  test("gives equivalent facet URLs one cache entry and renders it once", async ({ request }) => {
    const id = randomUUID();
    const first = await request.get(`/shop?gender=women&occasion=${id}&utm_source=x`);
    const second = await request.get(`/shop?occasion=${id}&gender=women`);
    expect(first.headers()["x-shop-cache"]).toBe("miss");
    expect(second.headers()["x-shop-cache"]).toBe("hit");
    expect(await second.text()).toBe(await first.text());
    expect(first.headers()["cache-control"]).toBe("s-maxage=60, stale-while-revalidate");
  });

  test("keeps the two locales apart", async ({ request }) => {
    const id = randomUUID();
    expect((await request.get(`/shop?note=${id}`)).headers()["x-shop-cache"]).toBe("miss");
    expect((await request.get(`/en/shop?note=${id}`)).headers()["x-shop-cache"]).toBe("miss");
    expect((await request.get(`/en/shop?note=${id}`)).headers()["x-shop-cache"]).toBe("hit");
  });

  test("renders search, price and size URLs live and answers them no-store", async ({ request }) => {
    for (const qs of [`?q=${randomUUID()}`, "?priceMin=100000", "?priceMax=400000", "?size=50"]) {
      const response = await request.get(`/shop${qs}`);
      expect(response.status(), qs).toBe(200);
      expect(response.headers()["cache-control"], qs).toBe(NO_STORE);
      expect(response.headers()["x-shop-cache"], qs).toBe("bypass");
      expect(response.headers()["x-robots-tag"], qs).toBe("noindex, follow");
    }
  });

  test("marks a URL whose parameters are all ignored noindex even though it shares the plain page's entry", async ({ request }) => {
    await request.get("/shop");
    const junk = await request.get(`/shop?utm_source=${randomUUID()}`);
    // Fresh, or the plain page's older entry served while it refreshes: either way, the plain entry.
    expect(["hit", "stale"]).toContain(junk.headers()["x-shop-cache"]);
    expect(junk.headers()["x-robots-tag"]).toBe("noindex, follow");
  });

  test("never sets a cookie on a shared page", async ({ request }) => {
    const response = await request.get(`/shop?brand=${randomUUID()}`, { headers: { cookie: "nuxt-session=forged" } });
    expect(response.headers()["set-cookie"]).toBeUndefined();
  });
});

test.describe("shop page indexing", () => {
  test("renders the hreflang pair on the plain pages only, and noindex,follow on a queried URL", async ({ request }) => {
    for (const [path, locale] of [["/shop", "fa"], ["/en/shop", "en"]] as const) {
      const plain = await (await request.get(path)).text();
      const alternates = [...plain.matchAll(/<link[^>]*>/g)].map((match) => match[0]).filter((tag) => /rel="alternate"/.test(tag) && /hreflang=/.test(tag));
      const pair = alternates.map((tag) => [/hreflang="([^"]+)"/.exec(tag)![1], new URL(/href="([^"]+)"/.exec(tag)![1]!, "http://x").pathname]);
      expect(pair, `${path} alternates`).toEqual([["fa-IR", "/shop"], ["en", "/en/shop"], ["x-default", "/shop"]]);
      expect(plain, `${path} canonical`).toContain(`rel="canonical" href="`);
      const queried = await (await request.get(`${path}?gender=women&brand=${randomUUID()}`)).text();
      expect(queried, `${locale} queried`).not.toMatch(/<link[^>]*rel="alternate"[^>]*hreflang=|<link[^>]*hreflang="[^"]*"[^>]*rel="alternate"/);
      expect(queried, `${locale} queried`).toContain("noindex, follow");
      expect(queried, `${locale} canonical`).toMatch(new RegExp(`rel="canonical" href="[^"?]*${path === "/shop" ? "/shop" : "/en/shop"}"`));
    }
  });

  test("robots.txt does not disallow the shop or any query URL, and the sitemap lists exactly the two plain catalog pages", async ({ request }) => {
    const robots = await (await request.get("/robots.txt?mockProductionEnv=true")).text();
    expect(robots).not.toMatch(/Disallow:[ \t]*\S/);
    for (const [file, path] of [["fa-IR", "/shop"], ["en", "/en/shop"]] as const) {
      const sitemap = await (await request.get(`/__sitemap__/${file}.xml?mockProductionEnv=true`)).text();
      const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1]!).pathname + new URL(match[1]!).search);
      expect(locs, file).toContain(path);
      expect(locs.filter((loc) => loc.startsWith(path) && loc !== path), file).toEqual([]);
      expect(locs.some((loc) => loc.includes("?")), file).toBe(false);
    }
  });
});
