import { describe, expect, it } from "vitest";
import { parseCatalogDocument } from "../../../shared/utils/catalog-import/parse";
import { isValidImportPath, resolvePerfumes } from "../../../shared/utils/catalog-import/resolve-perfumes";

const run = (perfumes: unknown[], over: Partial<Parameters<typeof resolvePerfumes>[0]> = {}) => {
  const parsed = parseCatalogDocument(JSON.stringify({ format: "perfume-shop-catalog", version: 1, perfumes }));
  return resolvePerfumes({
    perfumes: parsed.perfumes,
    records: { brand: [], "scent-note": [], occasion: [] },
    existing: { brand: new Map(), "scent-note": new Map([["oud", "Oud"]]), occasion: new Map([["evening", "Evening"]]) },
    takenSlugs: new Set(),
    sizes: [{ sizeMl: 10, enabled: true }, { sizeMl: 30, enabled: false }],
    files: new Set(["a.jpg"]),
    taxonomyFiles: new Set(),
    ...over,
  });
};
const codes = (r: { reasons: { code: string }[] }) => r.reasons.map((x) => x.code);

describe("resolvePerfumes", () => {
  it("leaves out unknown keys and sent-but-invalid values, with the path", () => {
    const [a, b, c] = run([{ nameEn: "A", descriptonEn: "x" }, { nameEn: "B", gender: "robot" }, { nameEn: "C", prices: { "10": "650,000" } }]).perfumes;
    expect(a!.reasons).toEqual([{ code: "unknown_key", path: "perfumes[0].descriptonEn", params: {} }]);
    expect(b!.reasons[0]).toMatchObject({ code: "invalid_value", params: { field: "gender", schemaCode: "invalid" } });
    expect(c!.reasons[0]).toMatchObject({ code: "invalid_value", params: { field: "prices" } });
  });

  it("needs an identity, derives the slug, skips a taken one and leaves out repeats", () => {
    const { perfumes } = run([{ nameFa: "فقط" }, { nameEn: "Oud Nuit" }, { slug: "taken" }, { slug: "dup" }, { nameEn: "Dup" }], { takenSlugs: new Set(["taken"]) });
    expect(codes(perfumes[0]!)).toEqual(["perfume_identity_missing"]);
    expect(perfumes[1]).toMatchObject({ slug: "oud-nuit", slugDerived: true, outcome: "draft" });
    expect(perfumes[2]).toMatchObject({ outcome: "skipped" });
    expect(codes(perfumes[2]!)).toEqual(["slug_exists"]);
    expect([perfumes[3]!, perfumes[4]!].map((p) => [p.outcome, codes(p)])).toEqual([["left_out", ["slug_repeated_in_file"]], ["left_out", ["slug_repeated_in_file"]]]);
  });

  it("resolves mentions: brand by name is new, note must exist, blocked entries leave the perfume out", () => {
    const blocked = { kind: "scent-note" as const, path: "scentNotes[0]", nameEn: "Rose", nameFa: null, outcome: "left_out" as const, image: null, reasons: [], warnings: [] };
    const out = run([{ nameEn: "A", brand: "Fresh", notes: ["oud"], occasions: ["EVENING"] }, { nameEn: "B", notes: ["Nope"] }, { nameEn: "C", notes: ["Rose"] }], { records: { brand: [], "scent-note": [blocked], occasion: [] } });
    expect(out.perfumes[0]).toMatchObject({ brand: { name: "Fresh", isNew: true }, notes: [{ name: "Oud", isNew: false }] });
    expect(out.mentionedBrands.map((b) => b.nameEn)).toEqual(["Fresh"]);
    expect(codes(out.perfumes[1]!)).toEqual(["reference_unresolved"]);
    expect(codes(out.perfumes[2]!)).toEqual(["reference_blocked"]);
  });

  it("does not create a mention-only brand when its perfume is left out", () => {
    expect(run([{ nameEn: "A", brand: "Ghost", notes: ["Nope"] }]).mentionedBrands).toEqual([]);
  });

  it("checks sizes: unknown is an error, disabled is ignored with a warning, a missing enabled price is unmet", () => {
    const [unknown, disabled, partial] = run([{ nameEn: "A", prices: { "15": 5 } }, { nameEn: "B", prices: { "30": 5, "10": 7 } }, { nameEn: "C" }]).perfumes;
    expect(unknown!.reasons[0]).toMatchObject({ code: "unknown_bottle_size", params: { ml: "15" } });
    expect(disabled!.warnings[0]).toMatchObject({ code: "size_disabled_ignored", params: { ml: 30 } });
    expect(disabled).toMatchObject({ prices: { "10": 7 }, lowestPrice: 7 });
    expect(partial!.requirements.find((r) => r.key === "prices")).toEqual({ key: "prices", met: false, params: { missing: [10] } });
  });

  it("publishes a complete perfume and lists a draft's unmet requirements", () => {
    const full = { slug: "x", nameEn: "X", nameFa: "ایکس", descriptionEn: "d", descriptionFa: "ت", brand: "B", notes: ["Oud"], occasions: ["Evening"], gender: "men", temperature: "warm", prices: { "10": 1 }, images: [{ file: "a.jpg", altEn: "a", altFa: "ا" }] };
    const [done, draft] = run([full, { ...full, slug: "y", images: [{ file: "a.jpg", altEn: "a" }] }]).perfumes;
    expect(done!.outcome).toBe("published");
    expect(draft!.outcome).toBe("draft");
    expect(draft!.requirements.find((r) => r.key === "images")).toMatchObject({ met: false, params: { fields: ["images.0.altFa"] } });
  });

  it("checks image references", () => {
    const img = (images: unknown[]) => run([{ nameEn: "A", images }]).perfumes[0]!;
    expect(codes(img([{ file: "../x.jpg" }]))).toEqual(["image_path_invalid"]);
    expect(codes(img([{ file: "a.jpg" }, { file: "a.jpg" }]))).toEqual(["duplicate_image_in_perfume"]);
    expect(codes(img([{ file: "nope.jpg" }]))).toEqual(["image_file_missing"]);
    expect(codes(img([{ file: "a.jpg", primary: true }, { file: "b.jpg", primary: true }]))).toContain("multiple_primary_images");
    expect(img([{ file: "a.jpg" }]).warnings.map((w) => w.code)).toEqual(["primary_defaulted"]);
  });

  it("lists unreferenced files and validates paths", () => {
    expect(run([{ nameEn: "A" }], { files: new Set(["a.jpg", "z.jpg"]) }).notices).toHaveLength(2);
    for (const bad of ["/a", "a\\b", "a//b", "./a", "C:/a"]) expect(isValidImportPath(bad), bad).toBe(false);
    expect(isValidImportPath("brands/a b.jpg")).toBe(true);
  });
});
