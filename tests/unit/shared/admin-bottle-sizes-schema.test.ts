import { describe, expect, it } from "vitest";
import { MAX_BOTTLE_SIZE_PRICES_PER_SAVE, bottleSizeInputSchema, bottleSizePricesBodySchema, bottleSizePricesQuerySchema } from "../../../shared/schemas/admin-bottle-sizes";

describe("bottle size input", () => {
  it("accepts a whole number of millilitres from 1 to 1000", () => {
    expect(bottleSizeInputSchema.parse({ sizeMl: 15 })).toEqual({ sizeMl: 15 });
    expect(bottleSizeInputSchema.parse({ sizeMl: 1 })).toEqual({ sizeMl: 1 });
    expect(bottleSizeInputSchema.parse({ sizeMl: 1000 })).toEqual({ sizeMl: 1000 });
  });

  it("reads Persian, Arabic-Indic and Western digits typed as text", () => {
    expect(bottleSizeInputSchema.parse({ sizeMl: "۱۵" })).toEqual({ sizeMl: 15 });
    expect(bottleSizeInputSchema.parse({ sizeMl: "٧٥" })).toEqual({ sizeMl: 75 });
    expect(bottleSizeInputSchema.parse({ sizeMl: " 30 " })).toEqual({ sizeMl: 30 });
  });

  it.each([0, -5, 1001, 12.5, "abc", "", "1e2", "12.5", null, undefined])("rejects %j with a field error on sizeMl", (value) => {
    const result = bottleSizeInputSchema.safeParse({ sizeMl: value });
    expect(result.success).toBe(false);
    if (!result.success) expect(Object.keys(result.error.flatten().fieldErrors)).toEqual(["sizeMl"]);
  });

  it("names the failure: required, invalid, out of range", () => {
    const code = (value: unknown) => {
      const result = bottleSizeInputSchema.safeParse({ sizeMl: value });
      return result.success ? null : result.error.flatten().fieldErrors.sizeMl?.[0];
    };
    expect(code(undefined)).toBe("required");
    expect(code("")).toBe("required");
    expect(code("abc")).toBe("invalid");
    expect(code(12.5)).toBe("invalid");
    expect(code(0)).toBe("out_of_range");
    expect(code(1001)).toBe("out_of_range");
  });
});

const ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

describe("bottle size prices body", () => {
  it("accepts whole positive Toman by perfume id", () => {
    expect(bottleSizePricesBodySchema.parse({ prices: { [ID]: 1_500_000 } })).toEqual({ prices: { [ID]: 1_500_000 } });
    expect(bottleSizePricesBodySchema.parse({ prices: {} })).toEqual({ prices: {} });
  });

  it.each([0, -1, 12.5, "100", null])("rejects the price %j", (price) => {
    const result = bottleSizePricesBodySchema.safeParse({ prices: { [ID]: price } });
    expect(result.success).toBe(false);
  });

  it("rejects a key that is not a perfume id, and a missing or malformed prices field", () => {
    expect(bottleSizePricesBodySchema.safeParse({ prices: { nope: 100 } }).success).toBe(false);
    expect(bottleSizePricesBodySchema.safeParse({}).success).toBe(false);
    expect(bottleSizePricesBodySchema.safeParse({ prices: [100] }).success).toBe(false);
  });

  it("allows 100 entries in one save and rejects 101", () => {
    const entries = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`0190a1b2-c3d4-7e5f-8a9b-${String(i).padStart(12, "0")}`, 1000]));
    expect(MAX_BOTTLE_SIZE_PRICES_PER_SAVE).toBe(100);
    expect(bottleSizePricesBodySchema.safeParse({ prices: entries(100) }).success).toBe(true);
    const over = bottleSizePricesBodySchema.safeParse({ prices: entries(101) });
    expect(over.success).toBe(false);
    if (!over.success) expect(over.error.issues[0]?.message).toBe("too_many");
  });
});

describe("bottle size prices query", () => {
  it("defaults to the missing scope on page 1", () => {
    expect(bottleSizePricesQuerySchema.parse({})).toEqual({ scope: "missing", page: 1 });
    expect(bottleSizePricesQuerySchema.parse({ scope: "all", page: "3" })).toEqual({ scope: "all", page: 3 });
  });

  it.each([{ scope: "everything" }, { page: "0" }, { page: "x" }])("rejects %j", (query) => {
    expect(bottleSizePricesQuerySchema.safeParse(query).success).toBe(false);
  });
});
