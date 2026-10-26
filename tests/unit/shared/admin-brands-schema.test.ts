// @vitest-environment node
import { describe, expect, it } from "vitest";
import { brandInputSchema } from "../../../shared/schemas/admin-brands";
import { adminOptionsQuerySchema } from "../../../shared/schemas/admin-options";

describe("brand input", () => {
  it("trims both names and turns a blank Persian alias into null", () => {
    expect(brandInputSchema.parse({ nameEn: "  Dior ", nameFa: "   " })).toEqual({ nameEn: "Dior", nameFa: null });
    expect(brandInputSchema.parse({ nameEn: "Dior", nameFa: " دیور " })).toEqual({ nameEn: "Dior", nameFa: "دیور" });
    expect(brandInputSchema.parse({ nameEn: "Dior" })).toEqual({ nameEn: "Dior", nameFa: null });
  });

  it("requires a non-blank English name", () => {
    for (const body of [{}, { nameEn: "" }, { nameEn: "   " }, { nameEn: 5 }]) {
      const result = brandInputSchema.safeParse(body);
      expect(result.success, JSON.stringify(body)).toBe(false);
      if (!result.success) expect(result.error.issues[0]!.path).toEqual(["nameEn"]);
    }
  });

  it("limits name length", () => {
    expect(brandInputSchema.safeParse({ nameEn: "x".repeat(201) }).success).toBe(false);
  });
});

describe("brand image fields", () => {
  const mediaObjectId = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

  it("accepts an image id with both alt texts, trimmed", () => {
    expect(brandInputSchema.parse({ nameEn: "Dior", imageMediaObjectId: mediaObjectId, imageAltFa: " لوگو ", imageAltEn: " Logo " })).toEqual({
      nameEn: "Dior",
      nameFa: null,
      imageMediaObjectId: mediaObjectId,
      imageAltFa: "لوگو",
      imageAltEn: "Logo",
    });
  });

  it("requires both alt texts once an image is set, as field errors on those fields", () => {
    const result = brandInputSchema.safeParse({ nameEn: "Dior", imageMediaObjectId: mediaObjectId, imageAltFa: "  " });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues.map((issue) => [issue.path[0], issue.message])).toEqual([["imageAltFa", "required"], ["imageAltEn", "required"]]);
  });

  it("treats a missing image as unchanged and null as removal", () => {
    expect(brandInputSchema.parse({ nameEn: "Dior" })).not.toHaveProperty("imageMediaObjectId");
    expect(brandInputSchema.parse({ nameEn: "Dior", imageMediaObjectId: null }).imageMediaObjectId).toBeNull();
  });

  it("rejects an id that is not a uuid", () => {
    expect(brandInputSchema.safeParse({ nameEn: "Dior", imageMediaObjectId: "nope", imageAltFa: "a", imageAltEn: "a" }).success).toBe(false);
  });
});

describe("options query", () => {
  const id = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
  it("defaults the limit to 50 and caps it at 50", () => {
    expect(adminOptionsQuerySchema.parse({})).toEqual({ limit: 50 });
    expect(adminOptionsQuerySchema.safeParse({ limit: "51" }).success).toBe(false);
    expect(adminOptionsQuerySchema.parse({ limit: "10" }).limit).toBe(10);
  });

  it("parses a comma-separated list of ids and rejects non-uuids", () => {
    expect(adminOptionsQuerySchema.parse({ ids: `${id},${id}` }).ids).toEqual([id, id]);
    expect(adminOptionsQuerySchema.safeParse({ ids: "nope" }).success).toBe(false);
  });

  it("trims q and treats blank as absent", () => {
    expect(adminOptionsQuerySchema.parse({ q: "  oud " }).q).toBe("oud");
    expect(adminOptionsQuerySchema.parse({ q: " " })).toEqual({ limit: 50 });
  });
});
