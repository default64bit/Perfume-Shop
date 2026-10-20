import { describe, expect, it } from "vitest";
import { bottleSizeInputSchema } from "../../../shared/schemas/admin-bottle-sizes";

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
