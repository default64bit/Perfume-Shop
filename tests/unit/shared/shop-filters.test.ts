import { describe, expect, it } from "vitest";
import { parseShopQuery, type ShopState } from "~~/shared/schemas/shop-query";
import { PRICE_STEP, activeGroupCount, withoutPrice, priceRangeOf, sliderBoundsOf, toggleFilter, withAvailable, withPriceRange, withSort } from "~~/shared/utils/shop-filters";

const ID_A = "0b7d1c52-3f1e-4c55-9a1e-6a7a2f0d9a01";
const ID_B = "1c8e2d63-4a2f-4d66-8b2f-7b8b3a1e0b02";
const empty = (): ShopState => parseShopQuery({});

describe("toggleFilter", () => {
  it("adds a value to its group and removes it when toggled again", () => {
    const on = toggleFilter(empty(), "gender", "women");
    expect(on.gender).toEqual(["women"]);
    expect(toggleFilter(on, "gender", "women").gender).toEqual([]);
  });

  it("keeps several values in one group (OR) and leaves other groups alone (AND)", () => {
    let state = toggleFilter(empty(), "gender", "women");
    state = toggleFilter(state, "gender", "men");
    state = toggleFilter(state, "temperature", "cold");
    state = toggleFilter(state, "brand", ID_B);
    state = toggleFilter(state, "brand", ID_A);
    expect(state.gender).toEqual(["women", "men"]);
    expect(state.temperature).toEqual(["cold"]);
    expect(state.brand).toEqual([ID_B, ID_A]);
  });

  it("keeps the search, sort, price and availability untouched", () => {
    const base = parseShopQuery({ q: "oud", sort: "cheapest", priceMin: "100000", available: "1" });
    const next = toggleFilter(base, "note", ID_A);
    expect(next).toMatchObject({ q: "oud", sort: "cheapest", priceMin: 100000, available: true, note: [ID_A] });
  });
});

describe("withAvailable and withSort", () => {
  it("switches availability on and off", () => {
    expect(withAvailable(empty(), true).available).toBe(true);
    expect(withAvailable(withAvailable(empty(), true), false).available).toBe(false);
  });
  it("sets the sort and keeps everything else", () => {
    const next = withSort(parseShopQuery({ q: "x", gender: "men" }), "popular");
    expect(next).toMatchObject({ q: "x", gender: ["men"], sort: "popular" });
  });
});

describe("sliderBoundsOf", () => {
  it("rounds the data bounds outward to the 10,000 step", () => {
    expect(PRICE_STEP).toBe(10_000);
    expect(sliderBoundsOf({ min: 150_000, max: 295_000 })).toEqual({ min: 150_000, max: 300_000 });
    expect(sliderBoundsOf({ min: 123_456, max: 400_000 })).toEqual({ min: 120_000, max: 400_000 });
  });
  it("has no slider without published perfumes or without a range", () => {
    expect(sliderBoundsOf({ min: null, max: null })).toBeNull();
    expect(sliderBoundsOf({ min: 150_000, max: 150_000 })).toBeNull();
    expect(sliderBoundsOf({ min: 150_000, max: 155_000 })).toEqual({ min: 150_000, max: 160_000 });
  });
});

describe("priceRangeOf", () => {
  const bounds = { min: 100_000, max: 400_000 };
  it("shows both knobs at the bounds when the URL has no price", () => {
    expect(priceRangeOf(empty(), bounds)).toEqual([100_000, 400_000]);
  });
  it("shows the URL's values and clamps them into the bounds", () => {
    expect(priceRangeOf(parseShopQuery({ priceMin: "150000", priceMax: "250000" }), bounds)).toEqual([150_000, 250_000]);
    expect(priceRangeOf(parseShopQuery({ priceMin: "10000", priceMax: "900000" }), bounds)).toEqual([100_000, 400_000]);
    expect(priceRangeOf(parseShopQuery({ priceMin: "500000" }), bounds)).toEqual([400_000, 400_000]);
  });
});

describe("withPriceRange", () => {
  const bounds = { min: 100_000, max: 400_000 };
  it("writes both bounds when both knobs moved", () => {
    expect(withPriceRange(empty(), [150_000, 250_000], bounds)).toMatchObject({ priceMin: 150_000, priceMax: 250_000 });
  });
  it("omits a bound whose knob rests at it", () => {
    const low = withPriceRange(empty(), [100_000, 250_000], bounds);
    expect(low.priceMin).toBeUndefined();
    expect(low.priceMax).toBe(250_000);
    const high = withPriceRange(empty(), [150_000, 400_000], bounds);
    expect(high.priceMin).toBe(150_000);
    expect(high.priceMax).toBeUndefined();
    const both = withPriceRange(parseShopQuery({ priceMin: "150000" }), [100_000, 400_000], bounds);
    expect(both.priceMin).toBeUndefined();
    expect(both.priceMax).toBeUndefined();
  });
  it("keeps the other parameters", () => {
    expect(withPriceRange(parseShopQuery({ q: "oud", gender: "men" }), [150_000, 250_000], bounds)).toMatchObject({ q: "oud", gender: ["men"] });
  });
});

describe("activeGroupCount and withoutPrice", () => {
  it("counts groups, not values: two genders are one group; price and available count once each", () => {
    expect(activeGroupCount(empty())).toBe(0);
    expect(activeGroupCount(toggleFilter(toggleFilter(empty(), "gender", "women"), "gender", "men"))).toBe(1);
    const state = withAvailable(withPriceRange(toggleFilter(toggleFilter(empty(), "gender", "women"), "temperature", "cold"), [100_000, 400_000], { min: 0, max: 1_000_000 }), true);
    expect(activeGroupCount(state)).toBe(4);
    expect(activeGroupCount({ ...empty(), priceMax: 400_000 })).toBe(1);
  });

  it("removes both price bounds and keeps everything else", () => {
    const next = withoutPrice({ ...toggleFilter(empty(), "gender", "men"), priceMin: 100_000, priceMax: 400_000, sort: "newest" });
    expect(next.priceMin).toBeUndefined();
    expect(next.priceMax).toBeUndefined();
    expect(next.gender).toEqual(["men"]);
    expect(next.sort).toBe("newest");
  });
});
