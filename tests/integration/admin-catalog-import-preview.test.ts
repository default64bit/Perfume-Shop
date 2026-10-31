// @vitest-environment node
import { beforeEach, expect, it } from "vitest";
import { createBrand } from "../../server/services/admin-brands.service";
import { catalogImportTemplate, fingerprintOf, previewCatalogImport, withImportLock } from "../../server/services/admin-catalog-import.service";
import type { DomainError } from "../../server/utils/domain-errors";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The import preview (admin-catalog-import spec): it resolves names against the catalog as it is now and writes nothing.
const catalog = (extra: Record<string, unknown>) => Buffer.from(JSON.stringify({ format: "perfume-shop-catalog", version: 1, ...extra }));
const rejection = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error as DomainError;
  }
  throw new Error("expected a rejection");
};

dbSuite("catalog import preview", () => {
  const fx = useCatalogFixtures();
  let userId: string;
  beforeEach(async () => {
    userId = await fx.user();
  });
  const tables = ["brands", "scent_notes", "occasions", "perfumes", "media_objects", "admin_audit_events"];
  const rowCounts = async () => Promise.all(tables.map(async (table) => Number((await fx.q(`SELECT count(*)::int AS n FROM ${table}`))[0]!.n)));

  it("reuses an existing record by case and the ends, creates new ones, and writes nothing", async () => {
    await createBrand({ db: fx.db }, { actorUserId: userId }, { nameEn: "Noor Atelier", nameFa: "نور" });
    const note = await fx.note("Oud", "عود");
    expect(note).toBeTruthy();
    const before = await rowCounts();
    const upload = {
      catalog: catalog({
        brands: [{ nameEn: " noor atelier " }, { nameEn: "Maison Aurel", nameFa: "مزون" }],
        scentNotes: [{ nameEn: "OUD", nameFa: "عود" }, { nameEn: "Rose", nameFa: "گل" }],
        occasions: [{ nameEn: "Evening" }],
      }),
      files: [],
      fields: {},
    };
    const preview = await previewCatalogImport({ db: fx.db }, upload);
    expect(preview.brands.map((record) => [record.nameEn, record.outcome])).toEqual([["Noor Atelier", "reuse"], ["Maison Aurel", "create"]]);
    expect(preview.scentNotes.map((record) => record.outcome)).toEqual(["reuse", "create"]);
    expect(preview.occasions[0]).toMatchObject({ outcome: "left_out", reasons: [{ code: "persian_name_required" }] });
    expect(preview.counts.brands).toEqual({ created: 1, reused: 1, leftOut: 0 });
    expect(preview.toCreate).toEqual({ total: 2, perfumes: 0, brands: 1, scentNotes: 1, occasions: 0 });
    expect(preview.fingerprint).toBe(fingerprintOf(upload));
    expect(await rowCounts()).toEqual(before);
  });

  it("refuses a whole file with the domain error and counts, ", async () => {
    const invalid = await rejection(previewCatalogImport({ db: fx.db }, { catalog: catalog({ version: 2 }), files: [], fields: {} }));
    expect([invalid.statusCode, invalid.data.code, invalid.data.issues]).toEqual([422, "import_invalid_file", [{ code: "invalid_version", path: "version" }]]);
    const over = await rejection(previewCatalogImport({ db: fx.db }, { catalog: catalog({ perfumes: Array.from({ length: 51 }, () => ({})) }), files: [], fields: {} }));
    expect([over.data.code, over.data.cap, over.data.limit, over.data.actual]).toEqual(["import_over_cap", "perfumes", 50, 51]);
    const template = await rejection(previewCatalogImport({ db: fx.db }, { catalog: catalog({ _example: "x" }), files: [], fields: {} }));
    expect(template.data.code).toBe("import_is_template");
  });

  it("previews perfumes against the catalog: existing slug skipped, existing brand reused, enabled and disabled sizes", async () => {
    await fx.size(10, true);
    await fx.size(20, true);
    await fx.size(30, false);
    await createBrand({ db: fx.db }, { actorUserId: userId }, { nameEn: "Noor Atelier", nameFa: "نور" });
    await fx.note("Oud", "عود");
    await fx.occasion("Evening", "شب");
    const taken = await fx.perfume({ status: "draft" });
    const complete = {
      nameEn: "Oud Nuit", nameFa: "عود نویت", descriptionEn: "d", descriptionFa: "ت", brand: "noor atelier", notes: ["OUD"], occasions: ["Evening"], gender: "men", temperature: "warm",
      prices: { "10": 650000, "20": 1150000, "30": 1 }, images: [{ file: "a.jpg", altEn: "a", altFa: "ا" }],
    };
    const upload = {
      catalog: catalog({
        perfumes: [
          complete,
          { nameEn: "Taken One" , slug: taken.slug },
          { nameEn: "Half", brand: "Brand New", notes: ["Oud"] },
          { nameEn: "Bad Size", prices: { "15": 5 } },
          { nameEn: "Ghost Note", notes: ["Nope"] },
        ],
      }),
      files: [{ name: "a.jpg", data: await (await import("sharp")).default({ create: { width: 8, height: 8, channels: 3, background: "#123456" } }).jpeg().toBuffer() }, { name: "stray.jpg", data: Buffer.from("y") }],
      fields: {},
    };
    const before = await rowCounts();
    const preview = await previewCatalogImport({ db: fx.db }, upload);
    expect(preview.perfumes.map((p) => p.outcome)).toEqual(["published", "skipped", "draft", "left_out", "left_out"]);
    expect(preview.perfumes[0]).toMatchObject({ slug: "oud-nuit", slugDerived: true, lowestPrice: 650000, prices: { "10": 650000, "20": 1150000 }, brand: { name: "Noor Atelier", isNew: false } });
    expect(preview.perfumes[0]!.warnings.map((w) => w.code)).toEqual(["size_disabled_ignored", "primary_defaulted"]);
    expect(preview.perfumes[1]!.reasons[0]).toMatchObject({ code: "slug_exists" });
    expect(preview.perfumes[2]!.requirements.filter((r) => !r.met).map((r) => r.key)).toContain("prices");
    expect(preview.perfumes[3]!.reasons[0]).toMatchObject({ code: "unknown_bottle_size" });
    expect(preview.perfumes[4]!.reasons[0]).toMatchObject({ code: "reference_unresolved" });
    expect(preview.brands.map((b) => [b.nameEn, b.outcome])).toEqual([["Brand New", "create"]]);
    expect(preview.notices).toEqual([{ code: "unreferenced_file", path: "", params: { file: "stray.jpg" } }]);
    expect(preview.toCreate).toMatchObject({ perfumes: 2, brands: 1, total: 3 });
    expect(await rowCounts()).toEqual(before);
  });

  it("decodes every referenced image in the preview, leaves out the owners of defects, and writes no row and no object", async () => {
    const sharp = (await import("sharp")).default;
    const good = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: { r: 1, g: 2, b: 3 } } }).jpeg().toBuffer();
    const before = await rowCounts();
    const preview = await previewCatalogImport(
      { db: fx.db },
      {
        catalog: catalog({
          brands: [{ nameEn: "Bad Logo", image: { file: "bad.jpg", altEn: "a", altFa: "ا" } }, { nameEn: "Good Logo", image: { file: "good.jpg", altEn: "a", altFa: "ا" } }],
          perfumes: [
            { nameEn: "Uses Bad Brand", brand: "Bad Logo" },
            { nameEn: "Shares", images: [{ file: "good.jpg" }] },
            { nameEn: "Corrupt", images: [{ file: "bad.jpg", altEn: "a" }] },
          ],
        }),
        files: [{ name: "good.jpg", data: good }, { name: "bad.jpg", data: Buffer.from("not an image") }],
        fields: {},
      },
    );
    expect(preview.brands.map((b) => [b.nameEn, b.outcome, b.reasons[0]?.code])).toEqual([["Bad Logo", "left_out", "image_unsupported_type"], ["Good Logo", "create", undefined]]);
    expect(preview.perfumes.map((p) => [p.outcome, p.reasons[0]?.code])).toEqual([["left_out", "reference_blocked"], ["draft", undefined], ["left_out", "image_unsupported_type"]]);
    expect(await rowCounts()).toEqual(before);
  });

  it("builds the template from the enabled sizes only, and previews it without its example line as new records and left-out perfumes", async () => {
    await fx.size(10, true);
    await fx.size(30, false);
    await fx.size(50, true);
    const template = await catalogImportTemplate({ db: fx.db });
    expect(Object.keys(template.perfumes[0]!.prices)).toEqual(["10", "50"]);
    const { _example, ...rest } = template;
    expect(_example).toBeTruthy();
    const preview = await previewCatalogImport({ db: fx.db }, { catalog: Buffer.from(JSON.stringify(rest)), files: [], fields: {} });
    expect([...preview.brands, ...preview.scentNotes, ...preview.occasions].filter((r) => r.outcome === "create").length).toBe(5);
    expect(preview.brands[0]).toMatchObject({ nameEn: "Maison Aurel", outcome: "left_out", reasons: [{ code: "image_file_missing" }] });
    expect(preview.perfumes.map((p) => p.outcome)).toEqual(Array(4).fill("left_out"));
    expect(preview.perfumes.every((p) => p.reasons.some((r) => r.code === "image_file_missing"))).toBe(true);
    expect(preview.perfumes[0]!.reasons.map((r) => r.code)).toContain("reference_blocked");
  });

  it("fingerprints the files: a changed byte, a renamed file or a different catalog changes it, part order does not", () => {
    const base = { catalog: catalog({}), files: [{ name: "a.jpg", data: Buffer.from("1") }, { name: "b.jpg", data: Buffer.from("2") }] };
    const fp = fingerprintOf(base);
    expect(fingerprintOf({ ...base, files: [...base.files].reverse() })).toBe(fp);
    expect(fingerprintOf({ ...base, files: [{ name: "a.jpg", data: Buffer.from("X") }, base.files[1]!] })).not.toBe(fp);
    expect(fingerprintOf({ ...base, files: [{ name: "c.jpg", data: Buffer.from("1") }, base.files[1]!] })).not.toBe(fp);
    expect(fingerprintOf({ ...base, catalog: catalog({ brands: [] }) })).not.toBe(fp);
  });

  it("lets one import run at a time per admin, across connections, and frees the lock when it ends", async () => {
    const other = await fx.user();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let started!: () => void;
    const running = new Promise<void>((resolve) => (started = resolve));
    const first = withImportLock(fx.db, userId, async () => {
      started();
      await held;
      return "done";
    });
    await running;
    const second = await rejection(withImportLock(fx.db, userId, async () => "never"));
    expect([second.statusCode, second.data.code]).toEqual([429, "import_in_progress"]);
    expect(await withImportLock(fx.db, other, async () => "other admin")).toBe("other admin");
    release();
    expect(await first).toBe("done");
    expect(await withImportLock(fx.db, userId, async () => "again")).toBe("again");
  });
});
