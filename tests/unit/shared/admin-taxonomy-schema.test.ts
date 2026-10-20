// @vitest-environment node
import { describe, expect, it } from "vitest";
import { scentNoteInputSchema, taxonomyInputSchema } from "../../../shared/schemas/admin-taxonomy";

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

describe("scent note image fields", () => {
  const mediaObjectId = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
  const names = { nameFa: "گل", nameEn: "Rose" };

  it("accepts an image id with both alt texts, trimmed", () => {
    expect(scentNoteInputSchema.parse({ ...names, imageMediaObjectId: mediaObjectId, imageAltFa: " گل رز ", imageAltEn: " Rose " })).toEqual({
      ...names,
      imageMediaObjectId: mediaObjectId,
      imageAltFa: "گل رز",
      imageAltEn: "Rose",
    });
  });

  it("requires both alt texts once an image is set, as field errors on those fields", () => {
    const result = scentNoteInputSchema.safeParse({ ...names, imageMediaObjectId: mediaObjectId, imageAltEn: " " });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues.map((issue) => [issue.path[0], issue.message])).toEqual([["imageAltFa", "required"], ["imageAltEn", "required"]]);
  });

  it("treats a missing image as unchanged and null as removal; occasions have no image fields", () => {
    expect(scentNoteInputSchema.parse(names)).not.toHaveProperty("imageMediaObjectId");
    expect(scentNoteInputSchema.parse({ ...names, imageMediaObjectId: null }).imageMediaObjectId).toBeNull();
    expect(taxonomyInputSchema.parse({ ...names, imageMediaObjectId: mediaObjectId })).toEqual(names);
  });
});
