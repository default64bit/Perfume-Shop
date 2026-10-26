// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildProductListUrlQuery, parseProductListUrl } from "../../../shared/utils/product-list-url";

const BRAND = "0190a1b2-0000-7000-8000-000000000001";

describe("parseProductListUrl", () => {
  it("reads every control from the URL query, with page 1 and no filters by default", () => {
    expect(parseProductListUrl({})).toEqual({ page: 1 });
    expect(parseProductListUrl({ q: " oud ", status: "draft", availability: "unavailable", brand: BRAND, gender: "both", temperature: "cold", page: "3" })).toEqual({
      q: "oud",
      status: "draft",
      availability: "unavailable",
      brand: BRAND,
      gender: "both",
      temperature: "cold",
      page: 3,
    });
    expect(parseProductListUrl({ brand: "none" }).brand).toBe("none");
  });

  it("drops unknown or invalid values instead of failing, keeping the valid ones", () => {
    expect(parseProductListUrl({ status: "gone", availability: "maybe", brand: "acme", gender: "kids", temperature: "hot", page: "0", q: "ok" })).toEqual({ page: 1, q: "ok" });
    expect(parseProductListUrl({ page: "abc" }).page).toBe(1);
    expect(parseProductListUrl({ page: "2.5" }).page).toBe(1);
  });

  it("takes the first value when a parameter is repeated, and ignores non-text values", () => {
    expect(parseProductListUrl({ status: ["published", "draft"] }).status).toBe("published");
    expect(parseProductListUrl({ q: ["a", "b"] }).q).toBe("a");
    expect(parseProductListUrl({ q: null, status: undefined })).toEqual({ page: 1 });
  });
});

describe("buildProductListUrlQuery", () => {
  it("writes only what differs from the defaults", () => {
    expect(buildProductListUrlQuery({ page: 1 })).toEqual({});
    expect(buildProductListUrlQuery({ page: 2, q: "oud", status: "draft", brand: "none" })).toEqual({ page: "2", q: "oud", status: "draft", brand: "none" });
  });

  it("round-trips through the parser", () => {
    const state = { page: 4, q: "عود", status: "published" as const, gender: "women" as const, temperature: "warm" as const, availability: "available" as const, brand: BRAND };
    expect(parseProductListUrl(buildProductListUrlQuery(state))).toEqual(state);
  });
});
