// @vitest-environment node
import { beforeEach, expect, it } from "vitest";
import { createBrand } from "../../server/services/admin-brands.service";
import { fingerprintOf, previewCatalogImport, withImportLock } from "../../server/services/admin-catalog-import.service";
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

  it("refuses a whole file with the domain error and counts, and a non-empty perfumes list for now", async () => {
    const invalid = await rejection(previewCatalogImport({ db: fx.db }, { catalog: catalog({ version: 2 }), files: [], fields: {} }));
    expect([invalid.statusCode, invalid.data.code, invalid.data.issues]).toEqual([422, "import_invalid_file", [{ code: "invalid_version", path: "version" }]]);
    const over = await rejection(previewCatalogImport({ db: fx.db }, { catalog: catalog({ perfumes: Array.from({ length: 51 }, () => ({})) }), files: [], fields: {} }));
    expect([over.data.code, over.data.cap, over.data.limit, over.data.actual]).toEqual(["import_over_cap", "perfumes", 50, 51]);
    const template = await rejection(previewCatalogImport({ db: fx.db }, { catalog: catalog({ _example: "x" }), files: [], fields: {} }));
    expect(template.data.code).toBe("import_is_template");
    const pending = await rejection(previewCatalogImport({ db: fx.db }, { catalog: catalog({ perfumes: [{}] }), files: [], fields: {} }));
    expect(pending.data.code).toBe("import_perfumes_pending");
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
