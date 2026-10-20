// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { AdminProductDocument } from "~~/shared/schemas/admin-products";
import {
  cleanPriceInput,
  detailRowErrors,
  emptyProductForm,
  formFromDocument,
  formToBody,
  isProductFormDirty,
  mapServerFieldErrors,
  priceErrors,
  slugForName,
  toPublicationDraft,
} from "~/utils/product-form";

const ID = (n: number) => `0190a1b2-0000-7000-8000-${String(n).padStart(12, "0")}`;
const document = (over: Partial<AdminProductDocument> = {}): AdminProductDocument => ({
  id: ID(1),
  nameFa: "عود",
  nameEn: "Oud",
  descriptionFa: null,
  descriptionEn: "Warm",
  slug: "oud",
  brandId: ID(2),
  noteIds: [ID(3)],
  occasionIds: [ID(4)],
  gender: "both",
  temperature: "warm",
  detailRows: [{ labelFa: "ماندگاری", valueFa: "زیاد", labelEn: "Longevity", valueEn: "High" }],
  prices: { [ID(5)]: 1000 },
  images: [{ mediaObjectId: ID(6), altFa: "الف", altEn: "A", previewUrl: "/p", width: 1, height: 1 }],
  primaryMediaObjectId: ID(6),
  status: "draft",
  availability: "available",
  updatedAt: "2026-10-19T21:00:00.000Z",
  brand: null,
  notes: [],
  occasions: [],
  enabledSizes: [{ id: ID(5), sizeMl: 30 }],
  readiness: { requirements: [], missing: [], ready: false, fieldErrors: {} },
  editableSections: ["basics", "classification", "details"],
  ...over,
});

describe("slugForName", () => {
  it("generates the slug from the English name", () => {
    expect(slugForName("Sultan Oud")).toBe("sultan-oud");
    expect(slugForName("عود")).toBe("");
  });
});

describe("the form and the document", () => {
  it("starts empty for a new product", () => {
    expect(emptyProductForm()).toMatchObject({ nameFa: "", nameEn: "", slug: "", slugTouched: false, brandId: null, noteIds: [], occasionIds: [], gender: "", temperature: "", detailRows: [], prices: {} });
  });

  it("loads a document into the form, treating an existing slug as edited (never regenerated from the name)", () => {
    const form = formFromDocument(document());
    expect(form).toMatchObject({ nameFa: "عود", descriptionFa: "", descriptionEn: "Warm", slug: "oud", slugTouched: true, brandId: ID(2), gender: "both" });
    expect(form.detailRows).toHaveLength(1);
    expect(form.detailRows[0]!.id).toBeTruthy();
    expect(formFromDocument(document({ slug: null })).slugTouched).toBe(false);
  });

  it("turns the form into the save body: blanks as null, prices and images from the form", () => {
    const doc = document();
    const body = formToBody({ ...formFromDocument(doc), descriptionEn: "  ", gender: "" });
    expect(body).toMatchObject({ nameFa: "عود", nameEn: "Oud", descriptionFa: null, descriptionEn: null, slug: "oud", brandId: ID(2), gender: null, temperature: "warm" });
    expect(body.noteIds).toEqual([ID(3)]);
    expect(body.detailRows).toEqual([{ labelFa: "ماندگاری", valueFa: "زیاد", labelEn: "Longevity", valueEn: "High" }]);
    expect(body.prices).toEqual({ [ID(5)]: 1000 });
    expect(body.images).toEqual([{ mediaObjectId: ID(6), altFa: "الف", altEn: "A" }]);
    expect(body.primaryMediaObjectId).toBe(ID(6));
  });

  it("sends nothing for prices and images of a new product", () => {
    const body = formToBody(emptyProductForm());
    expect(body).toMatchObject({ prices: {}, images: [], primaryMediaObjectId: null, noteIds: [], detailRows: [] });
  });

  it("builds the draft the readiness function looks at", () => {
    const doc = document();
    const draft = toPublicationDraft(formFromDocument(doc));
    expect(draft).toMatchObject({ nameEn: "Oud", slug: "oud", brandId: ID(2), gender: "both", prices: { [ID(5)]: 1000 } });
    expect(draft.images).toEqual([{ mediaObjectId: ID(6), altFa: "الف", altEn: "A" }]);
  });

  it("knows when the form differs from the loaded document", () => {
    const doc = document();
    const form = formFromDocument(doc);
    expect(isProductFormDirty(form, doc)).toBe(false);
    expect(isProductFormDirty({ ...form, nameEn: "Changed" }, doc)).toBe(true);
    expect(isProductFormDirty({ ...form, noteIds: [] }, doc)).toBe(true);
    expect(isProductFormDirty({ ...form, detailRows: [] }, doc)).toBe(true);
    expect(isProductFormDirty(emptyProductForm(), undefined)).toBe(false);
    expect(isProductFormDirty({ ...emptyProductForm(), nameFa: "x" }, undefined)).toBe(true);
  });
});

describe("prices in the form", () => {
  it("keeps only the digits that were typed, turning Persian and Arabic-Indic digits into ASCII", () => {
    expect(cleanPriceInput("1,500,000")).toBe("1500000");
    expect(cleanPriceInput("۱۵۰۰")).toBe("1500");
    expect(cleanPriceInput("١٢٣")).toBe("123");
    expect(cleanPriceInput("12abc3.5")).toBe("1235");
    expect(cleanPriceInput("")).toBe("");
  });

  it("loads document prices as typed text and sends positive whole numbers, leaving out empty fields", () => {
    const doc = document({ prices: { [ID(5)]: 1500, [ID(7)]: 2000 } });
    const form = formFromDocument(doc);
    expect(form.prices).toEqual({ [ID(5)]: "1500", [ID(7)]: "2000" });
    const body = formToBody({ ...form, prices: { ...form.prices, [ID(7)]: "  ", [ID(8)]: " 3000 " } });
    expect(body.prices).toEqual({ [ID(5)]: 1500, [ID(8)]: 3000 });
  });

  it("flags a typed price that is not a positive whole number, and not an empty one", () => {
    const form = { ...emptyProductForm(), prices: { [ID(5)]: "0", [ID(6)]: "", [ID(7)]: "100", [ID(8)]: "00" } };
    expect(priceErrors(form)).toEqual({ [`prices.${ID(5)}`]: "invalid", [`prices.${ID(8)}`]: "invalid" });
  });

  it("counts an edited price as a change", () => {
    const doc = document();
    const form = formFromDocument(doc);
    expect(isProductFormDirty({ ...form, prices: { [ID(5)]: "1501" } }, doc)).toBe(true);
    expect(isProductFormDirty({ ...form, prices: { ...form.prices, [ID(9)]: "  " } }, doc)).toBe(false);
  });
});

describe("images in the form", () => {
  const withImages = () => document({ images: [
    { mediaObjectId: ID(6), altFa: "الف", altEn: "A", previewUrl: "/p1", width: 10, height: 20 },
    { mediaObjectId: ID(7), altFa: null, altEn: null, previewUrl: "/p2", width: 30, height: 40 },
  ], primaryMediaObjectId: ID(7) });

  it("loads the images as slots with their preview, in order, and the primary", () => {
    const form = formFromDocument(withImages());
    expect(form.images.map((slot) => slot.value)).toEqual([
      { mediaObjectId: ID(6), altFa: "الف", altEn: "A", previewUrl: "/p1", width: 10, height: 20 },
      { mediaObjectId: ID(7), altFa: "", altEn: "", previewUrl: "/p2", width: 30, height: 40 },
    ]);
    expect(new Set(form.images.map((slot) => slot.key)).size).toBe(2);
    expect(form.primaryMediaObjectId).toBe(ID(7));
  });

  it("sends the filled slots in order with blank alt text as null, leaving empty slots out", () => {
    const form = formFromDocument(withImages());
    form.images.splice(1, 0, { key: "empty", value: null });
    const body = formToBody(form);
    expect(body.images).toEqual([{ mediaObjectId: ID(6), altFa: "الف", altEn: "A" }, { mediaObjectId: ID(7), altFa: null, altEn: null }]);
    expect(body.primaryMediaObjectId).toBe(ID(7));
  });

  it("sends no primary when the chosen one is no longer in the list, so the server uses the first", () => {
    const form = formFromDocument(withImages());
    form.images.pop();
    expect(formToBody(form).primaryMediaObjectId).toBeNull();
  });

  it("counts reordering, an alt change, a different primary and an added image as changes", () => {
    const doc = withImages();
    const base = formFromDocument(doc);
    expect(isProductFormDirty(base, doc)).toBe(false);
    expect(isProductFormDirty({ ...base, images: [...base.images].reverse() }, doc)).toBe(true);
    const edited = formFromDocument(doc);
    edited.images[0]!.value!.altEn = "Changed";
    expect(isProductFormDirty(edited, doc)).toBe(true);
    expect(isProductFormDirty({ ...base, primaryMediaObjectId: ID(6) }, doc)).toBe(true);
    expect(isProductFormDirty({ ...base, images: [...base.images, { key: "x", value: { mediaObjectId: ID(9), altFa: "", altEn: "", previewUrl: "/p" } }] }, doc)).toBe(true);
    // an empty slot is not a change
    expect(isProductFormDirty({ ...base, images: [...base.images, { key: "x", value: null }] }, doc)).toBe(false);
  });

  it("feeds the readiness draft with the filled images and their alt text", () => {
    expect(toPublicationDraft(formFromDocument(withImages())).images).toEqual([{ mediaObjectId: ID(6), altFa: "الف", altEn: "A" }, { mediaObjectId: ID(7), altFa: null, altEn: null }]);
  });
});

describe("detail row validation", () => {
  it("flags every blank field of a row, by row index and field", () => {
    const form = { ...emptyProductForm(), detailRows: [{ id: "a", labelFa: "x", valueFa: "", labelEn: " ", valueEn: "y" }, { id: "b", labelFa: "x", valueFa: "x", labelEn: "x", valueEn: "x" }] };
    expect(detailRowErrors(form)).toEqual({ "detailRows.0.valueFa": "required", "detailRows.0.labelEn": "required" });
  });

  it("is clean when every row is complete or there are none", () => {
    expect(detailRowErrors(emptyProductForm())).toEqual({});
  });
});

describe("server field errors", () => {
  it("maps API field errors to one code per form field", () => {
    expect(
      mapServerFieldErrors({ nameFa: ["too_long"], slug: ["slug_taken"], brandId: ["not_found"], "detailRows.1.labelEn": ["required"], noteIds: ["not_found", "duplicate"] }),
    ).toEqual({ nameFa: "too_long", slug: "slug_taken", brandId: "not_found", "detailRows.1.labelEn": "required", noteIds: "not_found" });
  });
});
