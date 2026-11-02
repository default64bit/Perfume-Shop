// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseShopQuery, type ShopState } from "~~/shared/schemas/shop-query";

const ID_A = "0b7d1c52-3f1e-4c55-9a1e-6a7a2f0d9a01";
const ID_B = "1c8e2d63-4a2f-4d66-8b2f-7b8b3a1e0b02";
const ID_C = "2d9f3e74-5b30-4e77-9c30-8c9c4b2f1c03";

const empty: ShopState = { brand: [], note: [], occasion: [], gender: [], temperature: [], available: false, sort: "newest" };

describe("parseShopQuery", () => {
  it("drops invalid values one by one and keeps the rest", () => {
    const state = parseShopQuery({ sort: "foo", brand: "not-a-uuid", priceMin: "abc", gender: "women" });
    expect(state).toEqual({ ...empty, gender: ["women"] });
  });

  it("reads one Promotion id, lowercased, and ignores a malformed one", () => {
    expect(parseShopQuery({ promotion: ID_A.toUpperCase() })).toEqual({ ...empty, promotion: ID_A });
    expect(parseShopQuery({ promotion: [ID_B, ID_A] })).toEqual({ ...empty, promotion: ID_B });
    expect(parseShopQuery({ promotion: "not-a-uuid" })).toEqual(empty);
    expect(parseShopQuery({ promotion: ["bad", ID_C] })).toEqual({ ...empty, promotion: ID_C });
  });

  it("returns the default state for an empty query and ignores unknown parameters", () => {
    expect(parseShopQuery({})).toEqual(empty);
    expect(parseShopQuery({ utm_source: "x", page: "3", cursor: "abc" })).toEqual(empty);
  });

  it("reads every filter group, lowercasing and deduplicating ids", () => {
    const state = parseShopQuery({
      q: "  oud royal ",
      brand: [ID_B.toUpperCase(), ID_A, ID_B],
      note: ID_C,
      occasion: [ID_A],
      gender: ["men", "women", "unisex", "men"],
      temperature: ["warm", "cold"],
      priceMin: "100000",
      priceMax: "400000",
      size: "50",
      available: "1",
      sort: "cheapest",
    });
    expect(state).toEqual({
      q: "oud royal",
      brand: [ID_A, ID_B],
      note: [ID_C],
      occasion: [ID_A],
      gender: ["men", "unisex", "women"],
      temperature: ["cold", "warm"],
      priceMin: 100000,
      priceMax: 400000,
      size: 50,
      available: true,
      sort: "cheapest",
    });
  });

  it("treats a missing sort and sort=newest the same, and accepts all seven sorts", () => {
    expect(parseShopQuery({ sort: "newest" })).toEqual(parseShopQuery({}));
    for (const sort of ["newest", "oldest", "cheapest", "expensive", "popular", "bestseller", "suggested"] as const) {
      expect(parseShopQuery({ sort }).sort).toBe(sort);
    }
  });

  it("drops anything that is not a non-negative integer price", () => {
    for (const bad of ["-5", "1.5", "1e3", " 5", "5 ", "", "abc", "99999999999999999999"]) {
      expect(parseShopQuery({ priceMin: bad }).priceMin, `priceMin=${bad}`).toBeUndefined();
    }
    expect(parseShopQuery({ priceMin: "0" }).priceMin).toBe(0);
  });

  it("drops both bounds when priceMin is greater than priceMax and keeps equal bounds", () => {
    expect(parseShopQuery({ priceMin: "500", priceMax: "100", gender: "men" })).toEqual({ ...empty, gender: ["men"] });
    expect(parseShopQuery({ priceMin: "500", priceMax: "500" })).toMatchObject({ priceMin: 500, priceMax: 500 });
  });

  it("accepts size as a whole ml and drops a size that is not enabled when the enabled sizes are known", () => {
    expect(parseShopQuery({ size: "50" }).size).toBe(50);
    for (const bad of ["0", "-10", "5.5", "abc", "1001"]) expect(parseShopQuery({ size: bad }).size, `size=${bad}`).toBeUndefined();
    expect(parseShopQuery({ size: "50" }, { enabledSizes: [10, 30, 50] }).size).toBe(50);
    expect(parseShopQuery({ size: "20" }, { enabledSizes: [10, 30, 50] }).size).toBeUndefined();
  });

  it("accepts only available=1", () => {
    expect(parseShopQuery({ available: "1" }).available).toBe(true);
    for (const bad of ["true", "0", "2", "", "yes"]) expect(parseShopQuery({ available: bad }).available, `available=${bad}`).toBe(false);
  });

  it("uses the first value of a single-value parameter and ignores null entries", () => {
    expect(parseShopQuery({ sort: ["cheapest", "oldest"] }).sort).toBe("cheapest");
    expect(parseShopQuery({ brand: [null, ID_A], q: null })).toEqual({ ...empty, brand: [ID_A] });
  });

  it("trims q, drops a blank q and cuts it at 100 characters without splitting a character", () => {
    expect(parseShopQuery({ q: "   " }).q).toBeUndefined();
    expect(parseShopQuery({ q: "x".repeat(150) }).q).toHaveLength(100);
    const emoji = parseShopQuery({ q: "😀".repeat(150) }).q!;
    expect(Array.from(emoji)).toHaveLength(100);
  });

  it("truncates multi-value groups at 50 values in total", () => {
    const ids = Array.from({ length: 60 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    const state = parseShopQuery({ brand: ids });
    expect(state.brand).toHaveLength(50);
    const mixed = parseShopQuery({ brand: ids.slice(0, 30), note: ids.slice(30, 60) });
    expect(mixed.brand.length + mixed.note.length).toBe(50);
    expect(mixed.brand).toHaveLength(30);
  });
});
