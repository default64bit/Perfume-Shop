// @vitest-environment node
import { describe, expect, it } from "vitest";
import { POPULAR_LIMIT, POPULAR_TABS, popularQuerySchema, tabFilter, perfumeMatchesPopularFilter } from "~~/shared/schemas/popular";
import { catalogLinks } from "~~/shared/utils/catalog-routes";

describe("popular query", () => {
  it("accepts exactly one of gender or temperature", () => {
    expect(popularQuerySchema.parse({ gender: "women" })).toEqual({ gender: "women" });
    expect(popularQuerySchema.parse({ gender: "men" })).toEqual({ gender: "men" });
    expect(popularQuerySchema.parse({ temperature: "cold" })).toEqual({ temperature: "cold" });
    expect(popularQuerySchema.parse({ temperature: "warm" })).toEqual({ temperature: "warm" });
  });

  it.each([{}, { gender: "women", temperature: "cold" }, { gender: "both" }, { gender: "unisex" }, { temperature: "hot" }, { gender: "men", extra: "1" }, { gender: ["men", "women"] }])(
    "rejects %j",
    (query) => {
      expect(popularQuerySchema.safeParse(query).success).toBe(false);
    },
  );

  it("shows seven perfumes per tab", () => {
    expect(POPULAR_LIMIT).toBe(7);
  });
});

describe("tabs and filters", () => {
  it("maps the four tabs, Women first, to their filters", () => {
    expect(POPULAR_TABS).toEqual(["women", "men", "cold", "warm"]);
    expect(tabFilter("women")).toEqual({ gender: "women" });
    expect(tabFilter("men")).toEqual({ gender: "men" });
    expect(tabFilter("cold")).toEqual({ temperature: "cold" });
    expect(tabFilter("warm")).toEqual({ temperature: "warm" });
  });

  it("puts a gender 'both' perfume in both gender tabs and in no other gender", () => {
    const both = { gender: "both", temperature: "warm" } as const;
    expect(perfumeMatchesPopularFilter(both, { gender: "women" })).toBe(true);
    expect(perfumeMatchesPopularFilter(both, { gender: "men" })).toBe(true);
    expect(perfumeMatchesPopularFilter({ gender: "women", temperature: "warm" }, { gender: "men" })).toBe(false);
    expect(perfumeMatchesPopularFilter({ gender: "men", temperature: "cold" }, { gender: "women" })).toBe(false);
  });

  it("matches temperature exactly", () => {
    expect(perfumeMatchesPopularFilter({ gender: "women", temperature: "cold" }, { temperature: "cold" })).toBe(true);
    expect(perfumeMatchesPopularFilter({ gender: "women", temperature: "cold" }, { temperature: "warm" })).toBe(false);
  });
});

describe("catalog popular link", () => {
  it("links to the Popular sort with the tab's filter, per locale", () => {
    expect(catalogLinks("fa").popular({ gender: "women" })).toBe("/shop?sort=popular&gender=women");
    expect(catalogLinks("en").popular({ temperature: "cold" })).toBe("/en/shop?sort=popular&temperature=cold");
    expect(catalogLinks("fa").popular()).toBe("/shop?sort=popular");
  });
});
