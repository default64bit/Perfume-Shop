// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseCatalogDocument } from "~~/shared/utils/catalog-import/parse";
import { identityKey, resolveTaxonomy, type ExistingTaxonomy } from "~~/shared/utils/catalog-import/resolve-taxonomy";
import type { ImportTaxonomyKind } from "~~/shared/schemas/admin-catalog-import";

type Entry = Record<string, unknown>;
const resolve = (kind: ImportTaxonomyKind, entries: Entry[], existing: [string, ExistingTaxonomy][] = []) => {
  const key = kind === "brand" ? "brands" : kind === "scent-note" ? "scentNotes" : "occasions";
  const parsed = parseCatalogDocument(JSON.stringify({ format: "perfume-shop-catalog", version: 1, [key]: entries }))[key];
  return resolveTaxonomy(kind, parsed, new Map(existing.map(([name, row]) => [identityKey(name), row])));
};
const codes = (list: { code: string }[]) => list.map((item) => item.code);
const image = { file: "b/x.jpg", altEn: "Logo", altFa: "لوگو" };

describe("identity within a kind", () => {
  it("folds case and the ends, lists every spelling folded, and keeps internal spaces different", () => {
    const records = resolve("brand", [{ nameEn: "Noor Atelier" }, { nameEn: " noor atelier " }, { nameEn: "Noor  Atelier" }]);
    expect(records.map((record) => record.nameEn)).toEqual(["Noor Atelier", "Noor  Atelier"]);
    expect(records[0]!.warnings[0]).toEqual({ code: "spellings_folded", path: "brands[0]", params: { variants: ["Noor Atelier", "noor atelier"] } });
    expect(records[1]!.warnings).toEqual([]);
  });

  it("leaves a blank English name out and never merges two of them", () => {
    const records = resolve("brand", [{ nameEn: " " }, { nameEn: "" }, { nameFa: "x" }]);
    expect(records.map((record) => record.outcome)).toEqual(["left_out", "left_out", "left_out"]);
    expect(records.every((record) => record.nameEn === null)).toBe(true);
  });

  it("keeps the same English name in two kinds as two records (each kind resolved on its own)", () => {
    expect(resolve("brand", [{ nameEn: "Rose" }])[0]!.outcome).toBe("create");
    expect(resolve("scent-note", [{ nameEn: "Rose", nameFa: "گل" }])[0]!.outcome).toBe("create");
  });
});

describe("combining descriptions of one new name", () => {
  it("treats identical repeats as one description and lets a blank attribute supply nothing", () => {
    const [record, ...rest] = resolve("brand", [{ nameEn: "Zar", nameFa: "زر" }, { nameEn: "zar", nameFa: "زر" }, { nameEn: "ZAR", nameFa: "  " }]);
    expect(rest).toEqual([]);
    expect(record).toMatchObject({ outcome: "create", nameFa: "زر" });
    expect(codes(record!.warnings)).toEqual(["spellings_folded", "identical_repeat"]);
  });

  it("combines attributes from different entries", () => {
    expect(resolve("brand", [{ nameEn: "Zar" }, { nameEn: "Zar", nameFa: "زر" }, { nameEn: "Zar", image }])[0]).toMatchObject({ outcome: "create", nameFa: "زر", image });
  });

  it("blocks a new name whose two descriptions give different values for one attribute", () => {
    const [record] = resolve("brand", [{ nameEn: "Atelier Zar", nameFa: "زر" }, { nameEn: "Atelier Zar", nameFa: "زرین" }]);
    expect(record).toMatchObject({ outcome: "left_out", reasons: [{ code: "name_conflict", path: "brands[0].nameFa", params: { kind: "brand", name: "Atelier Zar", attribute: "nameFa" } }] });
  });

  it("allows a brand with only an English name, but requires a Persian name for a note and an occasion", () => {
    expect(resolve("brand", [{ nameEn: "Plain" }])[0]).toMatchObject({ outcome: "create", nameFa: null });
    for (const kind of ["scent-note", "occasion"] as const) {
      expect(resolve(kind, [{ nameEn: "Oud" }])[0]).toMatchObject({ outcome: "left_out", reasons: [{ code: "persian_name_required", params: { kind } }] });
    }
  });
});

describe("images", () => {
  it("keeps an image only with both alt texts, otherwise drops it with a warning and still creates the record", () => {
    expect(resolve("brand", [{ nameEn: "A", image }])[0]!.image).toEqual(image);
    const dropped = resolve("brand", [{ nameEn: "A", image: { file: "x.jpg", altEn: "Logo" } }])[0]!;
    expect(dropped).toMatchObject({ outcome: "create", image: null });
    expect(codes(dropped.warnings)).toEqual(["image_dropped_missing_alt"]);
  });

  it("ignores alt text that has no image, with a warning", () => {
    const record = resolve("scent-note", [{ nameEn: "Oud", nameFa: "عود", image: { altEn: "Oud" } }])[0]!;
    expect(record).toMatchObject({ outcome: "create", image: null });
    expect(codes(record.warnings)).toEqual(["alt_without_image"]);
  });

  it("ignores any image on an occasion with a warning and never blocks it", () => {
    const record = resolve("occasion", [{ nameEn: "Evening", nameFa: "شب", image }])[0]!;
    expect(record).toMatchObject({ outcome: "create", image: null });
    expect(codes(record.warnings)).toEqual(["occasion_image_ignored"]);
  });
});

describe("a name that already exists", () => {
  const existing: [string, ExistingTaxonomy][] = [["Noor Atelier", { nameEn: "Noor Atelier", nameFa: "نور" }]];

  it("is reused unchanged, matched by case and the ends", () => {
    const [record] = resolve("brand", [{ nameEn: "noor atelier " }], existing);
    expect(record).toMatchObject({ outcome: "reuse", nameEn: "Noor Atelier", nameFa: "نور", image: null, reasons: [{ code: "name_exists" }] });
    expect(record!.warnings).toEqual([]);
  });

  it("warns for every attribute the file wrote that is not applied, including an image the existing row lacks", () => {
    const [record] = resolve("brand", [{ nameEn: "Noor Atelier", nameFa: "نور جدید", image }], existing);
    expect(record!.warnings.map((warning) => [warning.code, warning.params.attribute])).toEqual([["existing_not_updated", "nameFa"], ["existing_not_updated", "image"]]);
    expect(resolve("brand", [{ nameEn: "Noor Atelier", nameFa: "نور" }], existing)[0]!.warnings).toEqual([]);
  });

  it("warns when the file disagrees with itself about it, and still reuses it", () => {
    const [record] = resolve("brand", [{ nameEn: "Noor Atelier", nameFa: "الف" }, { nameEn: "Noor Atelier", nameFa: "ب" }], existing);
    expect(record).toMatchObject({ outcome: "reuse" });
    expect(codes(record!.warnings)).toContain("file_disagrees");
  });
});

describe("file order", () => {
  it("lists records by the first entry of each name, invalid entries in their place", () => {
    const records = resolve("brand", [{ nameEn: "B" }, { nameEn: 5 }, { nameEn: "A" }, { nameEn: "b" }]);
    expect(records.map((record) => [record.path, record.nameEn])).toEqual([["brands[0]", "B"], ["brands[1]", null], ["brands[2]", "A"]]);
  });
});
