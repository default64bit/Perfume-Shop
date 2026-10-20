// @vitest-environment node
import { describe, expect, it } from "vitest";
import { evaluatePublicationReadiness, PUBLICATION_KEYS, type PublicationDraft } from "../../../shared/utils/publication-readiness";

const SIZE_A = "0190a1b2-0000-7000-8000-00000000000a";
const SIZE_B = "0190a1b2-0000-7000-8000-00000000000b";
const ID = (n: number) => `0190a1b2-0000-7000-8000-${String(n).padStart(12, "0")}`;
const enabledSizeIds = [SIZE_A, SIZE_B];

const complete = (): PublicationDraft => ({
  nameFa: "عود سلطانی",
  nameEn: "Sultan Oud",
  descriptionFa: "توضیح",
  descriptionEn: "Description",
  slug: "sultan-oud",
  brandId: ID(1),
  noteIds: [ID(2)],
  occasionIds: [ID(3)],
  gender: "both",
  temperature: "warm",
  detailRows: [{ labelFa: "ماندگاری", valueFa: "زیاد", labelEn: "Longevity", valueEn: "High" }],
  prices: { [SIZE_A]: 1_500_000, [SIZE_B]: 2_400_000 },
  images: [{ mediaObjectId: ID(4), altFa: "بطری", altEn: "Bottle" }],
});
const evaluate = (draft: PublicationDraft, sizes: string[] = enabledSizeIds) => evaluatePublicationReadiness(draft, { enabledSizeIds: sizes });

describe("evaluatePublicationReadiness", () => {
  it("lists the ten requirements in a stable order", () => {
    expect(PUBLICATION_KEYS).toEqual(["names", "descriptions", "slug", "brand", "notes", "occasions", "attributes", "rows", "prices", "images"]);
    expect(evaluate(complete()).requirements.map((r) => r.key)).toEqual([...PUBLICATION_KEYS]);
  });

  it("is ready, with nothing missing and no field errors, for a complete perfume", () => {
    const result = evaluate(complete());
    expect(result).toMatchObject({ ready: true, missing: [], fieldErrors: {} });
    expect(result.requirements.every((r) => r.met)).toBe(true);
  });

  it("is not ready, with every key missing in order, for an empty draft", () => {
    const result = evaluate({});
    expect(result.ready).toBe(false);
    // `rows` is vacuously met (the detail rows are optional) and so is not missing.
    expect(result.missing).toEqual(["names", "descriptions", "slug", "brand", "notes", "occasions", "attributes", "prices", "images"]);
  });

  // Each row removes exactly one requirement from a complete perfume: only that key is missing.
  const breaks: Array<[string, (d: PublicationDraft) => void, string]> = [
    ["no Persian name", (d) => (d.nameFa = null), "names"],
    ["a blank English name", (d) => (d.nameEn = "   "), "names"],
    ["no Persian description", (d) => (d.descriptionFa = ""), "descriptions"],
    ["no English description", (d) => (d.descriptionEn = undefined), "descriptions"],
    ["no slug", (d) => (d.slug = null), "slug"],
    ["an invalid slug", (d) => (d.slug = "Sultan Oud"), "slug"],
    ["no brand", (d) => (d.brandId = null), "brand"],
    ["no scent note", (d) => (d.noteIds = []), "notes"],
    ["no occasion", (d) => (d.occasionIds = []), "occasions"],
    ["no gender", (d) => (d.gender = null), "attributes"],
    ["no temperature", (d) => (d.temperature = undefined), "attributes"],
    ["a detail row without a Persian label", (d) => (d.detailRows = [{ labelFa: " ", valueFa: "x", labelEn: "x", valueEn: "x" }]), "rows"],
    ["a detail row without an English value", (d) => (d.detailRows = [{ labelFa: "x", valueFa: "x", labelEn: "x", valueEn: "" }]), "rows"],
    ["a size without a price", (d) => (d.prices = { [SIZE_A]: 1000 }), "prices"],
    ["a zero price", (d) => (d.prices = { [SIZE_A]: 0, [SIZE_B]: 1000 }), "prices"],
    ["a negative price", (d) => (d.prices = { [SIZE_A]: -5, [SIZE_B]: 1000 }), "prices"],
    ["a fractional price", (d) => (d.prices = { [SIZE_A]: 10.5, [SIZE_B]: 1000 }), "prices"],
    ["no image", (d) => (d.images = []), "images"],
    ["an image without Persian alt text", (d) => (d.images = [{ mediaObjectId: ID(4), altFa: "", altEn: "Bottle" }]), "images"],
    ["an image without English alt text", (d) => (d.images = [{ mediaObjectId: ID(4), altFa: "بطری", altEn: null }]), "images"],
    ["one of two images without alt text", (d) => (d.images = [...d.images!, { mediaObjectId: ID(5), altFa: "", altEn: "" }]), "images"],
  ];
  it.each(breaks)("misses only %s", (_name, change, key) => {
    const draft = complete();
    change(draft);
    const result = evaluate(draft);
    expect(result.ready).toBe(false);
    expect(result.missing).toEqual([key]);
  });

  it("treats a price for a size that is not enabled as irrelevant, and ignores extra priced sizes", () => {
    const draft = complete();
    draft.prices = { ...draft.prices, [ID(99)]: 5 };
    expect(evaluate(draft).ready).toBe(true);
  });

  it("needs a price for every enabled size, so a newly enabled size makes a ready perfume not ready", () => {
    expect(evaluate(complete(), [...enabledSizeIds, ID(50)]).missing).toEqual(["prices"]);
  });

  it("cannot be ready when no bottle size is enabled", () => {
    expect(evaluate(complete(), []).missing).toEqual(["prices"]);
  });

  it("accepts optional detail rows as absent or empty", () => {
    const draft = complete();
    draft.detailRows = [];
    expect(evaluate(draft).ready).toBe(true);
    delete draft.detailRows;
    expect(evaluate(draft).ready).toBe(true);
  });

  it("reports several missing keys together, in requirement order", () => {
    const draft = complete();
    draft.images = [];
    draft.brandId = null;
    draft.nameEn = "";
    expect(evaluate(draft).missing).toEqual(["names", "brand", "images"]);
  });

  it("names the field behind each miss so the form can mark it", () => {
    const draft = complete();
    draft.nameFa = "";
    draft.descriptionEn = "";
    draft.slug = "Bad Slug";
    draft.prices = { [SIZE_A]: 1000 };
    draft.images = [{ mediaObjectId: ID(4), altFa: "", altEn: "ok" }];
    draft.detailRows = [{ labelFa: "", valueFa: "x", labelEn: "x", valueEn: "x" }];
    draft.gender = null;
    expect(evaluate(draft).fieldErrors).toEqual({
      nameFa: ["required"],
      descriptionEn: ["required"],
      slug: ["invalid"],
      gender: ["required"],
      "detailRows.0.labelFa": ["required"],
      [`prices.${SIZE_B}`]: ["required"],
      "images.0.altFa": ["required"],
    });
  });

  it("counts whitespace-only text as missing and never mutates the draft", () => {
    const draft = complete();
    draft.nameFa = "\n\t ";
    const before = JSON.stringify(draft);
    expect(evaluate(draft).missing).toEqual(["names"]);
    expect(JSON.stringify(draft)).toBe(before);
  });
});
