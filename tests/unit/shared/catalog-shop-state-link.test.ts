// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseShopQuery } from "~~/shared/schemas/shop-query";
import { catalogLinks } from "~~/shared/utils/catalog-routes";
import { languageSwitchHref } from "~~/shared/utils/locale-switch";

const ID = "0b7d1c52-3f1e-4c55-9a1e-6a7a2f0d9a01";

describe("catalogLinks.shopState", () => {
  it("links the plain catalog without a query per locale", () => {
    expect(catalogLinks("fa").shopState({})).toBe("/shop");
    expect(catalogLinks("en").shopState({})).toBe("/en/shop");
  });

  it("builds the full state, including available, in the stable parameter order", () => {
    const link = catalogLinks("en").shopState({ brand: [ID], gender: ["women"], priceMax: 400000, available: true, sort: "cheapest", q: "rose water" });
    expect(link).toBe(`/en/shop?q=rose%20water&brand=${ID}&gender=women&priceMax=400000&available=1&sort=cheapest`);
  });

  it("omits the default sort so sort=newest never appears", () => {
    expect(catalogLinks("fa").shopState({ sort: "newest" })).toBe("/shop");
  });

  it("is read back to the same state by the parser (build -> parse)", () => {
    const link = catalogLinks("fa").shopState({ note: [ID], temperature: ["warm"], size: 30, available: true });
    const params = new URL(link, "https://shop.example").searchParams;
    const query: Record<string, unknown> = {};
    for (const key of new Set(params.keys())) query[key] = params.getAll(key);
    expect(parseShopQuery(query)).toMatchObject({ note: [ID], temperature: ["warm"], size: 30, available: true });
  });
});

describe("locale switching on the shop", () => {
  it("keeps the query unchanged and swaps only the locale prefix", () => {
    const fa = catalogLinks("fa").shopState({ brand: [ID], sort: "cheapest", available: true });
    const search = fa.slice(fa.indexOf("?"));
    const href = languageSwitchHref({ target: "en", switchPath: "/en/shop", search, hash: "" });
    expect(href).toBe(catalogLinks("en").shopState({ brand: [ID], sort: "cheapest", available: true }));
    expect(href.slice(href.indexOf("?"))).toBe(search);
  });
});
