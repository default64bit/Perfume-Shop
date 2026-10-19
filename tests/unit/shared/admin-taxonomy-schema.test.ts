// @vitest-environment node
import { describe, expect, it } from "vitest";
import { taxonomyInputSchema } from "../../../shared/schemas/admin-taxonomy";

describe("scent note / occasion input", () => {
  it("trims both names", () => {
    expect(taxonomyInputSchema.parse({ nameFa: " گلاب ", nameEn: " Rose " })).toEqual({ nameFa: "گلاب", nameEn: "Rose" });
  });

  it("requires both names to be non-blank", () => {
    for (const [body, field] of [[{ nameEn: "Rose" }, "nameFa"], [{ nameFa: "گلاب", nameEn: "  " }, "nameEn"], [{}, "nameFa"]] as const) {
      const result = taxonomyInputSchema.safeParse(body);
      expect(result.success, JSON.stringify(body)).toBe(false);
      if (!result.success) expect(result.error.issues.map((issue) => issue.path[0])).toContain(field);
    }
  });

  it("limits name length", () => {
    expect(taxonomyInputSchema.safeParse({ nameFa: "x".repeat(201), nameEn: "Rose" }).success).toBe(false);
  });
});
