// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseShopQuery, type ShopState } from "~~/shared/schemas/shop-query";
import { buildShopQuery, normalizeShopQuery, shopQueryString } from "~~/shared/utils/shop-url";

const ID_A = "0b7d1c52-3f1e-4c55-9a1e-6a7a2f0d9a01";
const ID_B = "1c8e2d63-4a2f-4d66-8b2f-7b8b3a1e0b02";

describe("buildShopQuery", () => {
  it("omits everything that equals the default state", () => {
    expect(buildShopQuery({})).toEqual({});
    expect(buildShopQuery({ sort: "newest", brand: [], available: false })).toEqual({});
  });

  it("emits repeated values for multi-value groups and the single values as strings", () => {
    const query = buildShopQuery({
      q: "oud",
      brand: [ID_B, ID_A],
      gender: ["women"],
      priceMin: 100000,
      size: 50,
      available: true,
      sort: "cheapest",
    });
    expect(query).toEqual({
      q: "oud",
      brand: [ID_A, ID_B],
      gender: "women",
      priceMin: "100000",
      size: "50",
      available: "1",
      sort: "cheapest",
    });
  });
});

describe("shopQueryString", () => {
  it("writes a stable parameter order and encodes q", () => {
    const state: Partial<ShopState> = { sort: "oldest", gender: ["men", "women"], q: "rose water", brand: [ID_A] };
    expect(shopQueryString(state)).toBe(`q=rose%20water&brand=${ID_A}&gender=men&gender=women&sort=oldest`);
  });

  it("is empty for the default state", () => {
    expect(shopQueryString({})).toBe("");
  });

  it("round-trips: parsing what was built yields the same canonical state", () => {
    const state: ShopState = {
      q: "گل & رز",
      brand: [ID_A, ID_B],
      note: [],
      occasion: [ID_B],
      gender: ["unisex", "women"],
      temperature: ["cold"],
      priceMin: 0,
      priceMax: 400000,
      size: 30,
      available: true,
      sort: "suggested",
    };
    const search = new URLSearchParams(shopQueryString(state));
    const query: Record<string, unknown> = {};
    for (const key of new Set(search.keys())) query[key] = search.getAll(key);
    expect(parseShopQuery(query)).toEqual(state);
  });
});

describe("the Promotion filter in the address", () => {
  it("is written after available and before sort, and round-trips", () => {
    const state: ShopState = { ...parseShopQuery({}), brand: [ID_A], available: true, promotion: ID_B, sort: "cheapest" };
    expect(shopQueryString(state)).toBe(`brand=${ID_A}&available=1&promotion=${ID_B}&sort=cheapest`);
    expect(buildShopQuery({ promotion: ID_B })).toEqual({ promotion: ID_B });
    expect(parseShopQuery(Object.fromEntries(new URLSearchParams(shopQueryString(state))))).toEqual(state);
  });

  it("makes the state uncacheable, since the id is unbounded and its liveness changes with the clock", () => {
    expect(normalizeShopQuery({ promotion: ID_B }).cacheable).toBe(false);
    expect(normalizeShopQuery({ promotion: "junk" })).toMatchObject({ cacheable: true, queryString: "" });
  });
});

describe("normalizeShopQuery", () => {
  it("gives equivalent URLs one canonical query string and one cache key", () => {
    const one = normalizeShopQuery({ gender: "women", brand: ID_A, utm_source: "x" });
    const two = normalizeShopQuery({ brand: ID_A, gender: "women" });
    expect(one.cacheKey).toBe(two.cacheKey);
    expect(one.queryString).toBe(`brand=${ID_A}&gender=women`);
    expect(one.state).toEqual(two.state);
  });

  it("ignores duplicate values, value order, id case and a default sort", () => {
    const one = normalizeShopQuery({ brand: [ID_B, ID_A, ID_A], sort: "newest" });
    const two = normalizeShopQuery({ brand: [ID_A.toUpperCase(), ID_B] });
    expect(one.cacheKey).toBe(two.cacheKey);
  });

  it("treats the plain shop page as cacheable with an empty key", () => {
    expect(normalizeShopQuery({})).toMatchObject({ queryString: "", cacheKey: "", cacheable: true });
    expect(normalizeShopQuery({ utm_source: "x", page: "2" })).toMatchObject({ cacheKey: "", cacheable: true });
  });

  it("allows only the facet parameters, available and sort in a shared-cached state", () => {
    expect(normalizeShopQuery({ gender: "men", temperature: "cold", available: "1", sort: "cheapest", brand: ID_A, note: ID_B, occasion: ID_A }).cacheable).toBe(true);
    expect(normalizeShopQuery({ q: "oud" }).cacheable).toBe(false);
    expect(normalizeShopQuery({ priceMin: "100000" }).cacheable).toBe(false);
    expect(normalizeShopQuery({ priceMax: "400000" }).cacheable).toBe(false);
    expect(normalizeShopQuery({ size: "50" }).cacheable).toBe(false);
  });

  it("treats an invalid uncacheable parameter as absent, so the state stays cacheable", () => {
    expect(normalizeShopQuery({ q: "   ", priceMin: "abc", size: "zero" }).cacheable).toBe(true);
  });

  it("caps a cacheable state at 10 facet values in total", () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    expect(normalizeShopQuery({ brand: ids(10) }).cacheable).toBe(true);
    expect(normalizeShopQuery({ brand: ids(11) }).cacheable).toBe(false);
    expect(normalizeShopQuery({ brand: ids(6), note: ids(5) }).cacheable).toBe(false);
    expect(normalizeShopQuery({ brand: ids(8), gender: ["women", "men"] }).cacheable).toBe(true);
  });

  it("drops a size that is not enabled when the enabled sizes are known", () => {
    expect(normalizeShopQuery({ size: "20" }, { enabledSizes: [10, 30] }).state.size).toBeUndefined();
  });
});
