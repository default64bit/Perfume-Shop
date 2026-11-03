// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import type { DomainError } from "../../server/utils/domain-errors";
import { occasionService, scentNoteService } from "../../server/services/admin-taxonomy.service";
import sharp from "sharp";
import { uploadStagedImage } from "../../server/services/admin-media.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";
import { MemoryStorage } from "./support/memory-storage";

const ABSENT = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

dbSuite("admin scent notes and occasions", () => {
  const fx = useCatalogFixtures();
  let actorUserId: string;
  const ctx = () => ({ actorUserId, correlationId: "req-1" });
  const rejection = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      return error as DomainError;
    }
    throw new Error("expected a rejection");
  };

  beforeEach(async () => {
    actorUserId = await fx.user();
  });

  const kinds = [
    { name: "scent note", service: scentNoteService, table: "scent_notes", entity: "scent-note", prefix: "scent-note", make: (en: string, fa: string) => fx.note(en, fa), reference: (id: string, brandId: string) => fx.perfume({ brandId, notes: [id], status: "draft" }) },
    { name: "occasion", service: occasionService, table: "occasions", entity: "occasion", prefix: "occasion", make: (en: string, fa: string) => fx.occasion(en, fa), reference: (id: string, brandId: string) => fx.perfume({ brandId, occasions: [id], status: "draft" }) },
  ];

  describe.each(kinds)("$name", ({ service, table, entity, prefix, make, reference }) => {
    const audit = async (action: string) => await fx.q("SELECT * FROM admin_audit_events WHERE action = $1", [`${prefix}.${action}`]);
    const count = async () => (await fx.q(`SELECT 1 FROM ${table}`)).length;
    const input = (nameEn: string, nameFa = "نام") => ({ nameEn, nameFa });

    it("creates with a normalized search text and one audit event", async () => {
      const row = await service.create({ db: fx.db }, ctx(), input("Rose", "گل رز"));
      expect(row).toMatchObject({ nameEn: "Rose", nameFa: "گل رز", perfumeCount: 0 });
      const [stored] = await fx.q(`SELECT search_text FROM ${table} WHERE id = $1`, [row.id]);
      expect(stored!.search_text).toBe("rose گل رز");
      const [event] = await audit("create");
      expect(event).toMatchObject({ actor_user_id: actorUserId, entity_type: entity, entity_id: row.id, outcome: "success", correlation_id: "req-1" });
    });

    it("rejects a duplicate English name ignoring case and spaces, with no extra row or audit event", async () => {
      await service.create({ db: fx.db }, ctx(), input("Rose"));
      const error = await rejection(service.create({ db: fx.db }, ctx(), input("  rose ")));
      expect(error.statusCode).toBe(409);
      expect(error.data).toMatchObject({ code: "duplicate_name", fieldErrors: { nameEn: ["duplicate_name"] } });
      expect(await count()).toBe(1);
      expect(await audit("create")).toHaveLength(1);
    });

    it("allows a repeated Persian name", async () => {
      await service.create({ db: fx.db }, ctx(), input("Rose", "گل"));
      await expect(service.create({ db: fx.db }, ctx(), input("Lily", "گل"))).resolves.toBeDefined();
    });

    it("lists by English name with the perfume count, pages by 20, and searches both languages", async () => {
      const brandId = await fx.brand("House");
      const zed = await make("Zed", "زد");
      await make("amber", "عنبر");
      await reference(zed, brandId);
      const first = await service.list({ db: fx.db }, { page: 1 });
      expect(first.items.map((r) => [r.nameEn, r.perfumeCount])).toEqual([["amber", 0], ["Zed", 1]]);
      expect(first).toMatchObject({ total: 2, pageSize: 20 });
      expect((await service.list({ db: fx.db }, { page: 1, q: "عن" })).items.map((r) => r.nameEn)).toEqual(["amber"]);
      expect((await service.list({ db: fx.db }, { page: 9 }))).toMatchObject({ items: [], total: 2 });
      for (let i = 1; i <= 25; i += 1) await make(`Item ${String(i).padStart(2, "0")}`, `آیتم ${i}`);
      expect((await service.list({ db: fx.db }, { page: 2 })).items).toHaveLength(7);
    });

    it("updates the names, rebuilds the search text, and audits the before and after", async () => {
      const row = await service.create({ db: fx.db }, ctx(), input("Rose", "رز"));
      const updated = await service.update({ db: fx.db }, ctx(), row.id, input("Damask Rose", "رز دمشقی"));
      expect(updated).toMatchObject({ nameEn: "Damask Rose", nameFa: "رز دمشقی" });
      const [stored] = await fx.q(`SELECT search_text FROM ${table} WHERE id = $1`, [row.id]);
      expect(stored!.search_text).toBe("damask rose رز دمشقی");
      const [event] = await audit("update");
      expect(event!.change_summary).toEqual({ nameEn: { from: "Rose", to: "Damask Rose" }, nameFa: { from: "رز", to: "رز دمشقی" } });
    });

    it("rebuilds the search text of the perfumes that reference a renamed record, in the same transaction", async () => {
      const brandId = await fx.brand("House");
      const id = await make("Rose", "رز");
      const perfume = await reference(id, brandId);
      await service.update({ db: fx.db }, ctx(), id, input("Velvet Rose", "رز مخملی"));
      const [row] = await fx.q("SELECT search_text FROM perfumes WHERE id = $1", [perfume.id]);
      expect(row!.search_text).toContain("velvet rose");
      expect(row!.search_text).toContain("رز مخملی");
    });

    it("rejects a duplicate name on update and an unknown id", async () => {
      await make("Chanel", "شنل");
      const row = await service.create({ db: fx.db }, ctx(), input("Dior"));
      expect((await rejection(service.update({ db: fx.db }, ctx(), row.id, input(" CHANEL ")))).data.code).toBe("duplicate_name");
      expect((await rejection(service.update({ db: fx.db }, ctx(), ABSENT, input("X")))).statusCode).toBe(404);
      expect(await audit("update")).toHaveLength(0);
    });

    it("deletes an unreferenced record and audits it; 409 in_use keeps a referenced one", async () => {
      const row = await service.create({ db: fx.db }, ctx(), input("Rose"));
      await service.remove({ db: fx.db }, ctx(), row.id);
      expect(await count()).toBe(0);
      expect(await audit("delete")).toHaveLength(1);

      const brandId = await fx.brand("House");
      const used = await make("Oud", "عود");
      await reference(used, brandId);
      const error = await rejection(service.remove({ db: fx.db }, ctx(), used));
      expect([error.statusCode, error.data.code]).toEqual([409, "in_use"]);
      expect(await count()).toBe(1);
      expect(await audit("delete")).toHaveLength(1);
      expect((await rejection(service.remove({ db: fx.db }, ctx(), ABSENT))).statusCode).toBe(404);
    });

    it("serves read-only options by text, limit and ids", async () => {
      const ids = [await make("Oud", "عود"), await make("Musk", "مشک"), await make("Mint", "نعنا")];
      expect((await service.options({ db: fx.db }, { q: "mu", limit: 50 })).items.map((r) => r.nameEn)).toEqual(["Musk"]);
      expect((await service.options({ db: fx.db }, { limit: 2 })).items).toHaveLength(2);
      const byIds = await service.options({ db: fx.db }, { ids: [ids[0]!], limit: 50 });
      expect(byIds.items.map((r) => r.id)).toEqual([ids[0]]);
      expect(Object.keys(byIds.items[0]!).sort()).toEqual(["id", "imageUrl", "nameEn", "nameFa"]);
    });
  });

  describe("scent note images", () => {
    const BASE = "https://media.test/perfume-public";
    let storage: MemoryStorage;
    const deps = () => ({ db: fx.db, storage, mediaBaseUrl: BASE });
    const png = () => sharp({ create: { width: 80, height: 80, channels: 3, background: "teal" } }).png().toBuffer();
    const upload = async (by = actorUserId, purpose: "brand" | "scent-note" = "scent-note") =>
      (await uploadStagedImage({ db: fx.db, storage }, { userId: by }, { purpose, body: await png() })).id;
    const input = (mediaObjectId: string, nameEn = "Rose") => ({ nameFa: "گل رز", nameEn, imageMediaObjectId: mediaObjectId, imageAltFa: "گل", imageAltEn: "Rose petals" });
    const media = async (id: string) => (await fx.q("SELECT * FROM media_objects WHERE id = $1", [id]))[0]!;

    beforeEach(() => {
      storage = new MemoryStorage();
    });

    it("attaches a staged upload on create: promoted to the public bucket, private copy removed, shown on the row", async () => {
      const id = await upload();
      const stagingKey = (await media(id)).object_key as string;
      const note = await scentNoteService.create(deps(), ctx(), input(id));
      const row = await media(id);
      expect(row.bucket).toBe("public");
      expect(row.object_key).toMatch(/^images\/[0-9a-f-]{36}\.png$/);
      expect(storage.has("public", row.object_key as string)).toBe(true);
      expect(storage.has("private", stagingKey)).toBe(false);
      expect(note.image).toEqual({ mediaObjectId: id, url: `${BASE}/${row.object_key}`, width: 80, height: 80, altFa: "گل", altEn: "Rose petals" });
      const [stored] = await fx.q("SELECT image_media_object_id, image_alt_fa, image_alt_en FROM scent_notes WHERE id = $1", [note.id]);
      expect(stored).toMatchObject({ image_media_object_id: id, image_alt_fa: "گل", image_alt_en: "Rose petals" });
    });

    it("lists the image on the row and null for a note without one", async () => {
      await scentNoteService.create(deps(), ctx(), input(await upload(), "Rose"));
      await scentNoteService.create(deps(), ctx(), { nameFa: "عود", nameEn: "Oud" });
      const items = (await scentNoteService.list(deps(), { page: 1 })).items;
      expect(items.map((n) => [n.nameEn, n.image === null])).toEqual([["Oud", true], ["Rose", false]]);
    });

    it("refuses another admin's upload, a brand upload and an unknown id with media_invalid, creating nothing", async () => {
      const other = await fx.user();
      for (const id of [await upload(other), await upload(actorUserId, "brand"), "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"]) {
        const error = await rejection(scentNoteService.create(deps(), ctx(), input(id)));
        expect([error.statusCode, error.data.code]).toEqual([422, "media_invalid"]);
      }
      expect(await fx.q("SELECT 1 FROM scent_notes")).toHaveLength(0);
    });

    it("refuses an upload that already belongs to another record", async () => {
      const id = await upload();
      await scentNoteService.create(deps(), ctx(), input(id, "First"));
      expect((await rejection(scentNoteService.create(deps(), ctx(), input(id, "Second")))).data.code).toBe("media_invalid");
    });

    it("keeps the image on a re-save, replaces it with a new upload, and removes it with null", async () => {
      const first = await upload();
      const note = await scentNoteService.create(deps(), ctx(), input(first));
      const keyBefore = (await media(first)).object_key;
      const resaved = await scentNoteService.update(deps(), ctx(), note.id, { ...input(first), imageAltEn: "New alt" });
      expect(resaved.image).toMatchObject({ mediaObjectId: first, altEn: "New alt" });
      expect((await media(first)).object_key).toBe(keyBefore);

      expect((await scentNoteService.update(deps(), ctx(), note.id, { nameFa: "گل رز", nameEn: "Rose" })).image?.mediaObjectId).toBe(first);

      const second = await upload();
      expect((await scentNoteService.update(deps(), ctx(), note.id, input(second))).image?.mediaObjectId).toBe(second);
      expect((await media(first)).bucket).toBe("public"); // detached only; media-gc removes it later

      const removed = await scentNoteService.update(deps(), ctx(), note.id, { nameFa: "گل رز", nameEn: "Rose", imageMediaObjectId: null });
      expect(removed.image).toBeNull();
      const [stored] = await fx.q("SELECT image_media_object_id, image_alt_fa FROM scent_notes WHERE id = $1", [note.id]);
      expect(stored).toMatchObject({ image_media_object_id: null, image_alt_fa: null });
    });

    it("rolls everything back when the audit event cannot be written after promotion", async () => {
      const id = await upload();
      const before = await media(id);
      await expect(scentNoteService.create(deps(), { actorUserId: "00000000-0000-0000-0000-000000000000" }, input(id))).rejects.toThrow();
      expect(await fx.q("SELECT 1 FROM scent_notes")).toHaveLength(0);
      expect((await media(id)).bucket).toBe(before.bucket);
      expect(storage.has("private", before.object_key as string)).toBe(true);
    });

    it("records the image change in the audit summary", async () => {
      const note = await scentNoteService.create(deps(), ctx(), input(await upload()));
      await scentNoteService.update(deps(), ctx(), note.id, { nameFa: "گل رز", nameEn: "Rose", imageMediaObjectId: null });
      const [created] = await fx.q("SELECT change_summary FROM admin_audit_events WHERE action = 'scent-note.create'");
      const [updated] = await fx.q("SELECT change_summary FROM admin_audit_events WHERE action = 'scent-note.update'");
      expect(created!.change_summary).toMatchObject({ image: "set" });
      expect(updated!.change_summary).toEqual({ image: "removed" });
    });

    it("never shows an image on an occasion: the occasion service ignores image fields", async () => {
      const occasion = await occasionService.create(deps(), ctx(), { nameFa: "مهمانی", nameEn: "Party" });
      expect(occasion).not.toHaveProperty("image");
    });
  });
});
