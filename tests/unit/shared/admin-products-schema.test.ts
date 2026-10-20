// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  productAvailabilityBodySchema,
  productDocumentSchema,
  productListQuerySchema,
  productSaveSchema,
  productStateBodySchema,
} from "../../../shared/schemas/admin-products";

const ID = (n: number) => `0190a1b2-0000-7000-8000-${String(n).padStart(12, "0")}`;
const VERSION = "2026-10-19T21:00:00.000Z";
const fields = (parsed: { success: boolean; error?: { issues: { path: (string | number)[]; message: string }[] } }) =>
  (parsed.error?.issues ?? []).map((issue) => `${issue.path.join(".")}:${issue.message}`);

describe("product document", () => {
  it("accepts an empty draft: every field is optional", () => {
    expect(productDocumentSchema.parse({})).toEqual({ noteIds: [], occasionIds: [], detailRows: [], prices: {}, images: [] });
  });

  it("trims text, turns blank text into null, and keeps a valid slug", () => {
    const parsed = productDocumentSchema.parse({ nameFa: "  عود ", nameEn: "  ", descriptionEn: " text ", slug: " " });
    expect(parsed).toMatchObject({ nameFa: "عود", nameEn: null, descriptionEn: "text", slug: null });
    expect(productDocumentSchema.parse({ slug: "oud-royal" }).slug).toBe("oud-royal");
  });

  it("rejects an invalid slug, unknown gender and temperature, and non-uuid ids", () => {
    const parsed = productDocumentSchema.safeParse({ slug: "Oud Royal", gender: "kids", temperature: "hot", brandId: "x", noteIds: ["nope"], occasionIds: [ID(1), "nope"] });
    expect(fields(parsed)).toEqual(expect.arrayContaining(["slug:invalid", "gender:invalid", "temperature:invalid", "brandId:invalid", "noteIds.0:invalid", "occasionIds.1:invalid"]));
  });

  it("accepts the three genders and two temperatures", () => {
    for (const gender of ["women", "men", "both"]) expect(productDocumentSchema.parse({ gender }).gender).toBe(gender);
    for (const temperature of ["cold", "warm"]) expect(productDocumentSchema.parse({ temperature }).temperature).toBe(temperature);
  });

  it("rejects repeated notes, occasions and images", () => {
    const parsed = productDocumentSchema.safeParse({ noteIds: [ID(1), ID(1)], occasionIds: [ID(2), ID(2)], images: [{ mediaObjectId: ID(3) }, { mediaObjectId: ID(3) }] });
    expect(fields(parsed)).toEqual(expect.arrayContaining(["noteIds:duplicate", "occasionIds:duplicate", "images:duplicate"]));
  });

  it("requires every detail row to be complete in both languages, even for a draft", () => {
    const row = { labelFa: "ماندگاری", valueFa: "زیاد", labelEn: "Longevity", valueEn: "High" };
    expect(productDocumentSchema.parse({ detailRows: [row] }).detailRows).toEqual([row]);
    const parsed = productDocumentSchema.safeParse({ detailRows: [{ ...row, valueEn: "  " }, { ...row, labelFa: "" }] });
    expect(fields(parsed)).toEqual(["detailRows.0.valueEn:required", "detailRows.1.labelFa:required"]);
  });

  it("takes prices as positive whole Toman keyed by size id", () => {
    expect(productDocumentSchema.parse({ prices: { [ID(1)]: 1_500_000 } }).prices).toEqual({ [ID(1)]: 1_500_000 });
    for (const price of [0, -1, 1.5, "10", null]) {
      expect(productDocumentSchema.safeParse({ prices: { [ID(1)]: price } }).success, String(price)).toBe(false);
    }
    expect(productDocumentSchema.safeParse({ prices: { notAnId: 100 } }).success).toBe(false);
  });

  it("allows up to ten images, with alt text optional for a draft and trimmed", () => {
    const image = (n: number) => ({ mediaObjectId: ID(n), altFa: " بطری ", altEn: " " });
    expect(productDocumentSchema.parse({ images: [image(1)] }).images).toEqual([{ mediaObjectId: ID(1), altFa: "بطری", altEn: null }]);
    const eleven = Array.from({ length: 11 }, (_, i) => ({ mediaObjectId: ID(i + 1) }));
    expect(fields(productDocumentSchema.safeParse({ images: eleven }))).toContain("images:too_many");
  });

  it("needs the primary image to be one of the images", () => {
    expect(productDocumentSchema.parse({ images: [{ mediaObjectId: ID(1) }], primaryMediaObjectId: ID(1) }).primaryMediaObjectId).toBe(ID(1));
    expect(fields(productDocumentSchema.safeParse({ images: [{ mediaObjectId: ID(1) }], primaryMediaObjectId: ID(2) }))).toContain("primaryMediaObjectId:not_an_image");
    expect(fields(productDocumentSchema.safeParse({ primaryMediaObjectId: ID(2) }))).toContain("primaryMediaObjectId:not_an_image");
  });

  it("limits text lengths", () => {
    expect(productDocumentSchema.safeParse({ nameEn: "x".repeat(201) }).success).toBe(false);
    expect(productDocumentSchema.safeParse({ descriptionEn: "x".repeat(5001) }).success).toBe(false);
    expect(productDocumentSchema.safeParse({ descriptionEn: "x".repeat(5000) }).success).toBe(true);
  });
});

describe("product save (PUT) and state actions", () => {
  it("requires the document version on a full save", () => {
    expect(productSaveSchema.safeParse({}).success).toBe(false);
    expect(productSaveSchema.safeParse({ expectedUpdatedAt: "yesterday" }).success).toBe(false);
    expect(productSaveSchema.parse({ expectedUpdatedAt: VERSION }).expectedUpdatedAt).toBe(VERSION);
  });

  it("requires the version on publish, archive and restore", () => {
    expect(productStateBodySchema.parse({ expectedUpdatedAt: VERSION })).toEqual({ expectedUpdatedAt: VERSION });
    expect(productStateBodySchema.safeParse({}).success).toBe(false);
  });

  it("requires a boolean and the version on an availability change", () => {
    expect(productAvailabilityBodySchema.parse({ available: false, expectedUpdatedAt: VERSION })).toEqual({ available: false, expectedUpdatedAt: VERSION });
    expect(productAvailabilityBodySchema.safeParse({ available: "no", expectedUpdatedAt: VERSION }).success).toBe(false);
    expect(productAvailabilityBodySchema.safeParse({ available: true }).success).toBe(false);
  });
});

describe("product list query", () => {
  it("defaults to the first page with no filters", () => {
    expect(productListQuerySchema.parse({})).toEqual({ page: 1 });
  });

  it("parses each filter as one value, trimming q", () => {
    expect(
      productListQuerySchema.parse({ q: " oud ", status: "draft", availability: "unavailable", brand: ID(1), gender: "both", temperature: "cold", page: "3" }),
    ).toEqual({ q: "oud", status: "draft", availability: "unavailable", brand: ID(1), gender: "both", temperature: "cold", page: 3 });
  });

  it("accepts `none` as the brand filter for perfumes without a brand", () => {
    expect(productListQuerySchema.parse({ brand: "none" }).brand).toBe("none");
  });

  it("rejects invalid values", () => {
    for (const query of [{ status: "gone" }, { availability: "maybe" }, { brand: "acme" }, { gender: "kids" }, { temperature: "hot" }, { page: "0" }]) {
      expect(productListQuerySchema.safeParse(query).success, JSON.stringify(query)).toBe(false);
    }
  });

  it("does not accept a second value for one filter", () => {
    expect(productListQuerySchema.safeParse({ status: ["draft", "published"] }).success).toBe(false);
  });
});
