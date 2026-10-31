// @vitest-environment node
import sharp from "sharp";
import { beforeEach, expect, it } from "vitest";
import { commitCatalogImport, fingerprintOf } from "../../server/services/admin-catalog-import.service";
import type { DomainError } from "../../server/utils/domain-errors";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";
import { MemoryStorage } from "./support/memory-storage";

// The import commit (admin-catalog-import spec "Commit", "Audit"): brands, scent notes and occasions, each in its own
// transaction with its own audit event, decided anew against the catalog as it is now.
const document = (extra: Record<string, unknown>) => Buffer.from(JSON.stringify({ format: "perfume-shop-catalog", version: 1, ...extra }));
const rejection = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error as DomainError;
  }
  throw new Error("expected a rejection");
};

dbSuite("catalog import commit", () => {
  const fx = useCatalogFixtures();
  let userId: string;
  let storage: MemoryStorage;
  beforeEach(async () => {
    userId = await fx.user();
    storage = new MemoryStorage();
  });
  const deps = () => ({ db: fx.db, storage: () => storage });
  const upload = (extra: Record<string, unknown>, files: { name: string; data: Buffer }[] = [], fingerprint?: string) => {
    const base = { catalog: document(extra), files, fields: {} as Record<string, string> };
    return { ...base, fields: { fingerprint: fingerprint ?? fingerprintOf(base) } };
  };
  const events = () => fx.q(`SELECT action, entity_type, entity_id, correlation_id, change_summary FROM admin_audit_events ORDER BY created_at, id`);
  const jpeg = () => sharp({ create: { width: 40, height: 30, channels: 3, background: "#336699" } }).jpeg().toBuffer();

  it("creates each record with its own audit event carrying import: true and the commit's request id", async () => {
    const results = await commitCatalogImport(
      deps(),
      { actorUserId: userId, correlationId: "req-abc" },
      upload({ brands: [{ nameEn: "Maison Aurel", nameFa: "مزون" }], scentNotes: [{ nameEn: "Rose", nameFa: "گل" }], occasions: [{ nameEn: "Evening", nameFa: "شب" }] }),
    );
    expect(results.totals).toMatchObject({ created: 3, failed: 0, reused: 0 });
    expect(results.requestId).toBe("req-abc");
    expect(results.entries.map((entry) => [entry.kind, entry.outcome, Boolean(entry.id)])).toEqual([["brand", "created", true], ["scent-note", "created", true], ["occasion", "created", true]]);
    const rows = await events();
    expect(rows.map((row) => row.action)).toEqual(["brand.create", "scent-note.create", "occasion.create", "catalog.import"]);
    expect(rows.map((row) => row.correlation_id)).toEqual(Array(4).fill("req-abc"));
    for (const row of rows.slice(0, 3)) expect(row.change_summary).toMatchObject({ import: true });
    // The summary event holds counts only: no name, description, slug or file text.
    expect(JSON.stringify(rows[3]!.change_summary)).not.toMatch(/Maison|Rose|Evening/);
    expect(rows[3]!.change_summary).toMatchObject({ created: { brands: 1, scentNotes: 1, occasions: 1 }, file: { records: 3, images: 0 } });
  });

  it("committing the same files twice creates nothing the second time and writes no record event", async () => {
    const files = { brands: [{ nameEn: "Maison Aurel" }], scentNotes: [{ nameEn: "Rose", nameFa: "گل" }] };
    await commitCatalogImport(deps(), { actorUserId: userId }, upload(files));
    const before = await events();
    const again = await commitCatalogImport(deps(), { actorUserId: userId, correlationId: "second" }, upload(files));
    expect(again.totals).toMatchObject({ created: 0, reused: 2 });
    const after = await events();
    expect(after.map((row) => row.action)).toEqual([...before.map((row) => row.action), "catalog.import"]);
    expect(after.at(-1)!.change_summary).toMatchObject({ created: { brands: 0 }, reused: 2 });
  });

  it("answers 409 import_file_changed for a wrong fingerprint and writes nothing", async () => {
    const error = await rejection(commitCatalogImport(deps(), { actorUserId: userId }, upload({ brands: [{ nameEn: "Maison Aurel" }] }, [], "0".repeat(64))));
    expect([error.statusCode, error.data.code]).toEqual([409, "import_file_changed"]);
    expect(await fx.q(`SELECT count(*)::int AS n FROM brands`)).toEqual([{ n: 0 }]);
    expect(await events()).toEqual([]);
    // An image edited after the preview changes the fingerprint too.
    const original = upload({ brands: [{ nameEn: "Logo", image: { file: "l.jpg", altEn: "a", altFa: "ب" } }] }, [{ name: "l.jpg", data: await jpeg() }]);
    const edited = { ...original, files: [{ name: "l.jpg", data: await sharp({ create: { width: 41, height: 30, channels: 3, background: "#000" } }).jpeg().toBuffer() }] };
    expect((await rejection(commitCatalogImport(deps(), { actorUserId: userId }, edited))).data.code).toBe("import_file_changed");
  });

  it("stores a logo through the pipeline with the acting admin as uploader, public after the commit", async () => {
    const results = await commitCatalogImport(
      deps(),
      { actorUserId: userId },
      upload({ brands: [{ nameEn: "Maison Aurel", image: { file: "brands/aurel.jpg", altEn: "Logo", altFa: "لوگو" } }] }, [{ name: "brands/aurel.jpg", data: await jpeg() }]),
    );
    expect(results.totals.created).toBe(1);
    const media = await fx.q(`SELECT bucket, purpose, uploaded_by_user_id, object_key FROM media_objects`);
    expect(media).toHaveLength(1);
    expect(media[0]).toMatchObject({ bucket: "public", purpose: "brand", uploaded_by_user_id: userId });
    expect(storage.has("public", media[0]!.object_key as string)).toBe(true);
    expect(storage.keys("private")).toEqual([]);
    const brand = await fx.q(`SELECT image_media_object_id FROM brands`);
    expect(brand[0]!.image_media_object_id).toBeTruthy();
  });

  it("leaves a record out of the commit when its logo is missing, still creating the others", async () => {
    const results = await commitCatalogImport(
      deps(),
      { actorUserId: userId },
      upload({ brands: [{ nameEn: "No Logo File", image: { file: "gone.jpg", altEn: "a", altFa: "ب" } }, { nameEn: "Fine" }] }),
    );
    expect(results.entries.map((entry) => [entry.nameEn, entry.outcome])).toEqual([["No Logo File", "left_out"], ["Fine", "created"]]);
  });

  it("refuses a file that would create a perfume until the perfume commit exists, before writing anything", async () => {
    const error = await rejection(commitCatalogImport(deps(), { actorUserId: userId }, upload({ brands: [{ nameEn: "Maison Aurel" }], perfumes: [{ nameEn: "Oud Nuit", nameFa: "عود" }] })));
    expect(error.data.code).toBe("import_perfumes_pending");
    expect(await fx.q(`SELECT count(*)::int AS n FROM brands`)).toEqual([{ n: 0 }]);
  });

  it("reports a record whose transaction fails, carries on, and stops after three in a row as not attempted", async () => {
    storage.put = async () => {
      throw new Error("storage unavailable");
    };
    const logo = (name: string) => ({ nameEn: name, image: { file: `${name}.jpg`, altEn: "a", altFa: "ب" } });
    const names = ["A", "B", "C", "D"];
    const results = await commitCatalogImport(
      deps(),
      { actorUserId: userId, correlationId: "req-fail" },
      upload({ brands: names.map(logo) }, await Promise.all(names.map(async (n) => ({ name: `${n}.jpg`, data: await jpeg() })))),
    );
    expect(results.entries.map((entry) => entry.outcome)).toEqual(["failed", "failed", "failed", "not_attempted"]);
    expect(results.entries[0]!.reason).toMatchObject({ code: "commit_failed", params: { requestId: "req-fail" } });
    expect(results.entries[3]!.reason).toMatchObject({ code: "not_attempted", params: { reason: "consecutive_failures" } });
    expect(await fx.q(`SELECT count(*)::int AS n FROM brands`)).toEqual([{ n: 0 }]);
    expect((await events()).at(-1)!.change_summary).toMatchObject({ failed: 3, notAttempted: 1 });
  });

  it("stops at the deadline and reports the rest as not attempted", async () => {
    let clock = 0;
    const results = await commitCatalogImport(
      { ...deps(), now: () => (clock += 3 * 60 * 1000) },
      { actorUserId: userId },
      upload({ brands: [{ nameEn: "A" }, { nameEn: "B" }, { nameEn: "C" }] }),
    );
    expect(results.entries.map((entry) => entry.outcome)).toEqual(["created", "not_attempted", "not_attempted"]);
    expect(results.entries[1]!.reason!.params).toEqual({ reason: "deadline" });
  });
});
