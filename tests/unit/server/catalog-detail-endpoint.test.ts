import { describe, expect, it } from "vitest";
import { perfumeDetailSchema, perfumeSlugParamSchema } from "../../../shared/schemas/perfume-detail";
import { apiCacheControlFor, PUBLIC_API_CACHE_CONTROL } from "../../../shared/utils/route-rules";

describe("perfume detail contract", () => {
  it("is on the public allowlist with the shared cache header", () => {
    expect(apiCacheControlFor("/api/v1/catalog/perfumes/royal-oud")).toBe(PUBLIC_API_CACHE_CONTROL);
  });

  it("accepts url-safe slugs and rejects everything else before any lookup", () => {
    expect(perfumeSlugParamSchema.safeParse({ slug: "royal-oud-2" }).success).toBe(true);
    for (const slug of ["", "Royal", "a b", "a--b", "-a", "x".repeat(121)]) {
      expect(perfumeSlugParamSchema.safeParse({ slug }).success, slug).toBe(false);
    }
  });

  it("requires a null average only through the schema's nullable rating", () => {
    const base = {
      id: "1", slug: "s", name: { fa: "a", en: "a" }, description: { fa: "a", en: "a" }, brand: { fa: "a", en: "a" },
      gender: "both", temperature: "cold", notes: [], occasions: [], detailRows: [], images: [], sizes: [], promotion: null, unavailable: false,
    };
    expect(perfumeDetailSchema.safeParse({ ...base, rating: { average: null, count: 0 } }).success).toBe(true);
    expect(perfumeDetailSchema.safeParse({ ...base, rating: { average: 4.25, count: 4 } }).success).toBe(true);
  });
});
