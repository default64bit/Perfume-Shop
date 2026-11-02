// @vitest-environment node
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { commitCatalogImport, fingerprintOf, withImportLock } from "../../server/services/admin-catalog-import.service";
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

  describe("perfumes", () => {
    const complete = (extra: Record<string, unknown> = {}) => ({
      nameEn: "Oud Nuit", nameFa: "عود", descriptionEn: "d", descriptionFa: "ت", brand: "Maison Aurel", notes: ["Rose"], occasions: ["Evening"], gender: "both", temperature: "warm",
      detailRows: [{ labelEn: "a", labelFa: "ا", valueEn: "b", valueFa: "ب" }], prices: { "50": 1000000, "100": 1800000 },
      images: [{ file: "p/oud.jpg", altEn: "Oud", altFa: "عود" }], ...extra,
    });
    const taxonomy = { scentNotes: [{ nameEn: "Rose", nameFa: "گل" }], occasions: [{ nameEn: "Evening", nameFa: "شب" }] };
    const commitFile = async (perfumes: Record<string, unknown>[], extra: Record<string, unknown> = {}, correlationId = "req-p") =>
      commitCatalogImport(deps(), { actorUserId: userId, correlationId }, upload({ ...taxonomy, ...extra, perfumes }, [{ name: "p/oud.jpg", data: await jpeg() }]));
    beforeEach(async () => {
      await fx.size(50, true);
      await fx.size(100, true);
    });

    it("creates a complete perfume published and an incomplete one as a draft, in one transaction each, with both events and the images public or private", async () => {
      const results = await commitFile([complete(), complete({ nameEn: "Half", prices: { "50": 5 }, images: [] })]);
      expect(results.counts.perfumes).toMatchObject({ created: 2, published: 1, draft: 1 });
      expect(results.counts.brands.created).toBe(1);
      const rows = await events();
      const perfumeEvents = rows.filter((row) => String(row.action).startsWith("product."));
      expect(perfumeEvents.map((row) => row.action)).toEqual(["product.create", "product.publish", "product.create"]);
      for (const row of perfumeEvents) expect(row.change_summary).toMatchObject({ import: true });
      expect(rows.every((row) => row.correlation_id === "req-p")).toBe(true);
      const statuses = await fx.q(`SELECT name_en, status, availability FROM perfumes ORDER BY name_en`);
      expect(statuses).toEqual([{ name_en: "Half", status: "draft", availability: "available" }, { name_en: "Oud Nuit", status: "published", availability: "available" }]);
      const media = await fx.q(`SELECT bucket, purpose, uploaded_by_user_id FROM media_objects`);
      expect(media).toEqual([{ bucket: "public", purpose: "product", uploaded_by_user_id: userId }]);
      expect(storage.keys("private")).toEqual([]);
    });

    it("keeps a draft's images private until it is published", async () => {
      await commitFile([complete({ prices: { "50": 5 } })]);
      expect(await fx.q(`SELECT status FROM perfumes`)).toEqual([{ status: "draft" }]);
      expect(await fx.q(`SELECT bucket FROM media_objects`)).toEqual([{ bucket: "private" }]);
    });

    it("creates the perfume as a draft, not failed, when a size is enabled between preview and commit", async () => {
      const file = upload({ ...taxonomy, perfumes: [complete()] }, [{ name: "p/oud.jpg", data: await jpeg() }]);
      await fx.size(30, true);
      const results = await commitCatalogImport(deps(), { actorUserId: userId }, file);
      expect(results.entries.find((entry) => entry.kind === "perfume")).toMatchObject({ outcome: "created", status: "draft" });
      expect((await events()).filter((row) => row.action === "product.publish")).toEqual([]);
    });

    it("creates a mention-only brand inside the first perfume that needs it, and not when that perfume fails", async () => {
      const failing = await commitCatalogImport(
        { ...deps(), storage: () => Object.assign(storage, { put: async () => { throw new Error("down"); } }) },
        { actorUserId: userId },
        upload({ ...taxonomy, perfumes: [complete()] }, [{ name: "p/oud.jpg", data: await jpeg() }]),
      );
      expect(failing.entries.find((entry) => entry.kind === "perfume")?.outcome).toBe("failed");
      // One transaction: no brand, no perfume, no product event is left.
      expect(await fx.q(`SELECT count(*)::int AS n FROM brands`)).toEqual([{ n: 0 }]);
      expect(await fx.q(`SELECT count(*)::int AS n FROM perfumes`)).toEqual([{ n: 0 }]);
      expect((await events()).filter((row) => String(row.action).startsWith("product.") || row.action === "brand.create")).toEqual([]);
      storage = new MemoryStorage();
      const results = await commitFile([complete(), complete({ nameEn: "Second" })]);
      expect(results.counts.brands.created).toBe(1);
      expect((await events()).filter((row) => row.action === "brand.create")).toHaveLength(1);
    });

    it("skips an existing slug and, committing the same files twice, creates nothing the second time", async () => {
      await commitFile([complete()]);
      const again = await commitFile([complete()], {}, "req-2");
      expect(again.counts.perfumes).toMatchObject({ created: 0, skipped: 1 });
      expect(again.entries.find((entry) => entry.kind === "perfume")?.reason).toMatchObject({ code: "slug_exists" });
      expect(await fx.q(`SELECT count(*)::int AS n FROM perfumes`)).toEqual([{ n: 1 }]);
    });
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

  describe("resilience", () => {
    const withLogo = async (names: string[]) => upload({ brands: names.map((n) => ({ nameEn: n, image: { file: `${n}.jpg`, altEn: "a", altFa: "ب" } })) }, await Promise.all(names.map(async (n) => ({ name: `${n}.jpg`, data: await jpeg() }))));

    it("a perfume whose transaction fails is absent, the earlier ones stay and the next is attempted", async () => {
      await fx.size(50, true);
      const perfume = (n: string) => ({ nameEn: n, nameFa: "ع", descriptionEn: "d", descriptionFa: "ت", brand: `${n} Brand`, images: [{ file: "p.jpg", altEn: "a", altFa: "ب" }] });
      let puts = 0;
      const realPut = storage.put.bind(storage);
      storage.put = async (...args: Parameters<typeof realPut>) => {
        puts += 1;
        if (puts === 3) throw new Error("down");
        return realPut(...args);
      };
      const results = await commitCatalogImport(deps(), { actorUserId: userId, correlationId: "req-3rd" }, upload({ perfumes: ["One", "Two", "Three", "Four"].map(perfume) }, [{ name: "p.jpg", data: await jpeg() }]));
      expect(results.entries.filter((entry) => entry.kind === "perfume").map((entry) => entry.outcome)).toEqual(["created", "created", "failed", "created"]);
      expect(await fx.q(`SELECT name_en FROM perfumes ORDER BY name_en`)).toEqual([{ name_en: "Four" }, { name_en: "One" }, { name_en: "Two" }]);
      expect(await fx.q(`SELECT count(*)::int AS n FROM brands WHERE name_en = 'Three Brand'`)).toEqual([{ n: 0 }]);
      expect(results.entries.find((entry) => entry.outcome === "failed")).toMatchObject({ path: "perfumes[2]", nameEn: "Three", reason: { code: "commit_failed", params: { requestId: "req-3rd" } } });
    });

    it("a record another admin created in between is reused (brand) or skipped (perfume), never an error, and earlier records stay", async () => {
      const racer = await fx.user();
      let raced = false;
      const realPut = storage.put.bind(storage);
      storage.put = async (...args: Parameters<typeof realPut>) => {
        if (!raced) {
          raced = true;
          // Another admin's import commits the same name while this one is mid-record.
          await fx.q(`INSERT INTO brands (name_en, name_fa, search_text) VALUES ('Racing','x','racing')`);
        }
        return realPut(...args);
      };
      const results = await commitCatalogImport(deps(), { actorUserId: userId }, await withLogo(["Before", "Racing", "After"]));
      expect(results.entries.map((entry) => [entry.nameEn, entry.outcome])).toEqual([["Before", "created"], ["Racing", "reused"], ["After", "created"]]);
      expect(racer).toBeTruthy();
      expect(await fx.q(`SELECT count(*)::int AS n FROM brands`)).toEqual([{ n: 3 }]);
    });

    it("a perfume whose slug was taken in between is skipped as slug_exists", async () => {
      await fx.size(50, true);
      let raced = false;
      const realPut = storage.put.bind(storage);
      storage.put = async (...args: Parameters<typeof realPut>) => {
        if (!raced) {
          raced = true;
          const made = await fx.perfume({ brandId: await fx.brand("Other"), status: "draft", nameEn: "Taken", nameFa: "x" });
          await fx.q(`UPDATE perfumes SET slug = NULL WHERE id = $1`, [made.id]);
          await fx.q(`UPDATE perfume_slugs SET slug = 'taken-slug' WHERE perfume_id = $1`, [made.id]);
          await fx.q(`UPDATE perfumes SET slug = 'taken-slug' WHERE id = $1`, [made.id]);
        }
        return realPut(...args);
      };
      const results = await commitCatalogImport(deps(), { actorUserId: userId }, upload({ perfumes: [{ slug: "taken-slug", nameEn: "Taken Slug", nameFa: "ع", images: [{ file: "p.jpg", altEn: "a", altFa: "ب" }] }] }, [{ name: "p.jpg", data: await jpeg() }]));
      expect(results.entries[0]).toMatchObject({ outcome: "skipped", reason: { code: "slug_exists" } });
    });

    it("a commit runs to its end whatever the caller does, and the admin's next import is 429 until then", async () => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const realPut = storage.put.bind(storage);
      let started!: () => void;
      const reached = new Promise<void>((resolve) => (started = resolve));
      storage.put = async (...args: Parameters<typeof realPut>) => {
        started();
        await gate;
        return realPut(...args);
      };
      // The caller never awaits the result (a closed tab): the commit is still running to its end.
      const running = withImportLock(fx.db, userId, async () => commitCatalogImport(deps(), { actorUserId: userId }, await withLogo(["Slow"])));
      await reached;
      const second = await rejection(withImportLock(fx.db, userId, async () => "x"));
      expect([second.statusCode, second.data.code]).toEqual([429, "import_in_progress"]);
      release();
      expect((await running).totals.created).toBe(1);
      expect(await withImportLock(fx.db, userId, async () => "free")).toBe("free");
      expect((await events()).at(-1)!.action).toBe("catalog.import");
    });
  });
});
