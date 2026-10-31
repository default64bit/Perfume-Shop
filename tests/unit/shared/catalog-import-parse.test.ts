// @vitest-environment node
import { describe, expect, it } from "vitest";
import { IMPORT_CAPS } from "~~/shared/constants/catalog-import";
import { parseCatalogDocument, type ImportFileError } from "~~/shared/utils/catalog-import/parse";

const BOM = String.fromCharCode(0xfeff);
const doc = (extra: Record<string, unknown> = {}) => JSON.stringify({ format: "perfume-shop-catalog", version: 1, ...extra });
const refusal = (source: string) => {
  try {
    parseCatalogDocument(source);
  } catch (error) {
    return error as ImportFileError;
  }
  throw new Error("expected a refusal");
};

describe("parseCatalogDocument: the whole file", () => {
  it("accepts a document with no lists and ignores a leading byte order mark", () => {
    expect(parseCatalogDocument(doc()).brands).toEqual([]);
    expect(parseCatalogDocument(`${BOM}${doc({ brands: [{ nameEn: "A" }] })}`).brands).toHaveLength(1);
    expect(parseCatalogDocument(Buffer.from(`${BOM}${doc()}`, "utf8")).perfumeCount).toBe(0);
  });

  it("refuses text that is not JSON, a wrong or missing format or version, and an unknown top-level key", () => {
    expect(refusal("{ nope")).toMatchObject({ code: "import_invalid_file", detail: { issues: [{ code: "invalid_json" }] } });
    expect(refusal("[]").code).toBe("import_invalid_file");
    expect(refusal(JSON.stringify({ version: 1 })).detail.issues).toEqual([{ code: "invalid_format", path: "format" }]);
    expect(refusal(JSON.stringify({ format: "perfume-shop-catalog", version: 2 })).detail.issues).toEqual([{ code: "invalid_version", path: "version" }]);
    expect(refusal(JSON.stringify({ format: "perfume-shop-catalog", version: "1" })).code).toBe("import_invalid_file");
    expect(refusal(doc({ brand: [] })).detail.issues).toEqual([{ code: "unknown_key", path: "brand" }]);
    expect(refusal(doc({ brands: {} })).detail.issues).toEqual([{ code: "invalid_type", path: "brands" }]);
  });

  it("refuses an unchanged template by its reserved key before reading anything else", () => {
    expect(refusal(doc({ _example: "delete me", brands: "not even a list" })).code).toBe("import_is_template");
  });

  it("refuses a count over a cap with the limit and the actual value", () => {
    const perfumes = Array.from({ length: IMPORT_CAPS.perfumes + 1 }, () => ({}));
    expect(refusal(doc({ perfumes }))).toMatchObject({ code: "import_over_cap", detail: { cap: "perfumes", limit: 50, actual: 51 } });
    const entries = (n: number) => Array.from({ length: n }, (_, i) => ({ nameEn: `N${i}` }));
    expect(refusal(doc({ brands: entries(60), scentNotes: entries(41) }))).toMatchObject({ detail: { cap: "taxonomyEntries", limit: 100, actual: 101 } });
    expect(parseCatalogDocument(doc({ brands: entries(60), scentNotes: entries(40) })).brands).toHaveLength(60);
  });
});

describe("parseCatalogDocument: one entry", () => {
  const brand = (entry: unknown) => parseCatalogDocument(doc({ brands: [entry] })).brands[0]!;

  it("trims text and keeps a valid entry", () => {
    expect(brand({ nameEn: "  Maison Aurel ", nameFa: " مزون ", image: { file: "b/x.jpg", altEn: "a", altFa: "ا" } })).toMatchObject({
      path: "brands[0]",
      value: { nameEn: "Maison Aurel", nameFa: "مزون", image: { file: "b/x.jpg" } },
      reasons: [],
    });
  });

  it("leaves an entry with an unknown key out, naming the key's path", () => {
    expect(brand({ nameEn: "A", nameFr: "x" })).toMatchObject({ value: null, reasons: [{ code: "unknown_key", path: "brands[0].nameFr" }] });
    expect(brand({ nameEn: "A", image: { fle: "x" } }).reasons).toEqual([{ code: "unknown_key", path: "brands[0].image.fle", params: {} }]);
  });

  it("leaves out an entry whose value is sent but invalid, or whose English name is missing or blank", () => {
    expect(brand({ nameEn: "A".repeat(201) }).reasons).toEqual([{ code: "invalid_value", path: "brands[0].nameEn", params: { field: "nameEn", schemaCode: "too_long" } }]);
    expect(brand({ nameEn: "A", nameFa: 5 }).reasons[0]).toMatchObject({ code: "invalid_value", params: { field: "nameFa", schemaCode: "invalid" } });
    expect(brand({ nameEn: "A", image: { altEn: "x".repeat(301) } }).reasons[0]).toMatchObject({ path: "brands[0].image.altEn", params: { schemaCode: "too_long" } });
    for (const entry of [{}, { nameEn: "   " }, { nameEn: null }]) expect(brand(entry), JSON.stringify(entry)).toMatchObject({ value: null, reasons: [{ code: "invalid_value", params: { field: "nameEn" } }] });
    expect(brand("text").value).toBeNull();
  });

  it("does not let one bad entry affect its neighbours", () => {
    const result = parseCatalogDocument(doc({ brands: [{ nameEn: "A" }, { nameEn: 1 }, { nameEn: "C" }] })).brands;
    expect(result.map((entry) => entry.value?.nameEn ?? null)).toEqual(["A", null, "C"]);
  });
});
