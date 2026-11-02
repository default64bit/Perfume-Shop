// @vitest-environment node
import { describe, expect, it } from "vitest";
import { filterOptionsQuerySchema, filterOptionsSchema } from "~~/shared/schemas/filter-options";

describe("filterOptionsQuerySchema", () => {
  it("defaults the ordering locale to fa and accepts en", () => {
    expect(filterOptionsQuerySchema.parse({})).toEqual({ locale: "fa" });
    expect(filterOptionsQuerySchema.parse({ locale: "en" })).toEqual({ locale: "en" });
  });

  it("rejects an unknown locale", () => {
    expect(filterOptionsQuerySchema.safeParse({ locale: "de" }).success).toBe(false);
  });
});

describe("filterOptionsSchema", () => {
  const empty = { brands: [], notes: [], occasions: [], priceBounds: { min: null, max: null } };

  it("accepts an empty catalog with null price bounds", () => {
    expect(filterOptionsSchema.safeParse(empty).success).toBe(true);
  });

  it("requires integer Toman bounds and never null-like strings", () => {
    expect(filterOptionsSchema.safeParse({ ...empty, priceBounds: { min: 1.5, max: 10 } }).success).toBe(false);
    expect(filterOptionsSchema.safeParse({ ...empty, priceBounds: { min: "180,000", max: 10 } }).success).toBe(false);
  });

  it("has no per-option counts or sizes in its shape", () => {
    const keys = Object.keys(filterOptionsSchema.shape).sort();
    expect(keys).toEqual(["brands", "notes", "occasions", "priceBounds"]);
  });
});
