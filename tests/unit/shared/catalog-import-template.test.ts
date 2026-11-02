import { describe, expect, it } from "vitest";
import { ImportFileError, parseCatalogDocument } from "../../../shared/utils/catalog-import/parse";
import { buildCatalogTemplate } from "../../../shared/utils/catalog-import/template";

describe("the catalog template", () => {
  const template = buildCatalogTemplate([10, 20, 30, 50, 100]);

  it("starts with the _example line, which the importer refuses as the template", () => {
    expect(Object.keys(template)[0]).toBe("_example");
    expect(() => parseCatalogDocument(JSON.stringify(template))).toThrow(ImportFileError);
    try {
      parseCatalogDocument(JSON.stringify(template));
    } catch (error) {
      expect((error as ImportFileError).code).toBe("import_is_template");
    }
  });

  it("is a valid document once only that line is removed, with every entry valid", () => {
    const { _example, ...rest } = template;
    expect(_example).toBeTruthy();
    const parsed = parseCatalogDocument(JSON.stringify(rest));
    expect([...parsed.brands, ...parsed.scentNotes, ...parsed.occasions, ...parsed.perfumes].every((entry) => entry.value && entry.reasons.length === 0)).toBe(true);
    expect([parsed.brands.length, parsed.scentNotes.length, parsed.occasions.length, parsed.perfumes.length]).toEqual([2, 2, 2, 4]);
  });

  it("keys every complete perfume's prices by exactly the sizes given; the draft prices only some", () => {
    expect(Object.keys(template.perfumes[0]!.prices)).toEqual(["10", "20", "30", "50", "100"]);
    expect(Object.keys(buildCatalogTemplate([20, 50]).perfumes[1]!.prices)).toEqual(["20", "50"]);
    expect(Object.keys(template.perfumes[2]!.prices)).toEqual(["10"]);
    expect(Object.values(template.perfumes[0]!.prices).every((price) => Number.isInteger(price) && price > 0)).toBe(true);
  });
});
