// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { DomainError } from "../../server/utils/domain-errors";
import {
  brandOptions,
  createBrand,
  deleteBrand,
  listAdminBrands,
  updateBrand,
} from "../../server/services/admin-brands.service";
import sharp from "sharp";
import { uploadStagedImage } from "../../server/services/admin-media.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";
import { MemoryStorage } from "./support/memory-storage";

dbSuite("admin brands", () => {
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
  const audit = async (action: string) => await fx.q("SELECT * FROM admin_audit_events WHERE action = $1", [action]);

  beforeEach(async () => {
    actorUserId = await fx.user();
  });

  describe("create", () => {
    it("stores trimmed names, a normalized search text, and one audit event", async () => {
      const brand = await createBrand({ db: fx.db }, ctx(), { nameEn: "Dior", nameFa: "دیور" });
      expect(brand).toMatchObject({ nameEn: "Dior", nameFa: "دیور", perfumeCount: 0 });
      const [row] = await fx.q("SELECT name_en, search_text FROM brands WHERE id = $1", [brand.id]);
      expect(row).toMatchObject({ name_en: "Dior", search_text: "dior دیور" });
      const [event] = await audit("brand.create");
      expect(event).toMatchObject({ actor_user_id: actorUserId, entity_type: "brand", entity_id: brand.id, outcome: "success", correlation_id: "req-1" });
    });

    it("rejects a duplicate English name ignoring case and spaces as a field error, with no second row or audit event", async () => {
      await createBrand({ db: fx.db }, ctx(), { nameEn: "Dior", nameFa: null });
      const error = await rejection(createBrand({ db: fx.db }, ctx(), { nameEn: "dior", nameFa: null }));
      expect(error).toBeInstanceOf(DomainError);
      expect(error.statusCode).toBe(409);
      expect(error.data).toMatchObject({ code: "duplicate_name", fieldErrors: { nameEn: ["duplicate_name"] } });
      expect(await fx.q("SELECT 1 FROM brands")).toHaveLength(1);
      expect(await audit("brand.create")).toHaveLength(1);
    });
  });

  describe("list", () => {
    it("orders by English name, counts perfumes, and reports the total", async () => {
      const zara = await fx.brand("Zara");
      await fx.brand("amouage");
      await fx.perfume({ brandId: zara });
      await fx.perfume({ brandId: zara, status: "draft" });
      const result = await listAdminBrands({ db: fx.db }, { page: 1 });
      expect(result.total).toBe(2);
      expect(result.pageSize).toBe(20);
      expect(result.items.map((b) => [b.nameEn, b.perfumeCount])).toEqual([["amouage", 0], ["Zara", 2]]);
    });

    it("pages by 20 and returns an empty page past the end with the real total", async () => {
      for (let i = 1; i <= 25; i += 1) await fx.brand(`Brand ${String(i).padStart(2, "0")}`);
      const second = await listAdminBrands({ db: fx.db }, { page: 2 });
      expect(second.items).toHaveLength(5);
      expect(second.items[0]!.nameEn).toBe("Brand 21");
      const beyond = await listAdminBrands({ db: fx.db }, { page: 9 });
      expect(beyond).toMatchObject({ items: [], total: 25, page: 9 });
    });

    it("searches normalized English and Persian text, and treats % and _ literally", async () => {
      await fx.brand("Tom Ford", "تام فورد");
      await fx.brand("100% Pure");
      await fx.brand("Dior");
      const names = async (q: string) => (await listAdminBrands({ db: fx.db }, { page: 1, q })).items.map((b) => b.nameEn);
      expect(await names("tom f")).toEqual(["Tom Ford"]);
      expect(await names("تام")).toEqual(["Tom Ford"]);
      expect(await names("%")).toEqual(["100% Pure"]);
      expect(await names("_")).toEqual([]);
    });
  });

  describe("update", () => {
    it("changes the names, rebuilds the search text, and audits the before and after", async () => {
      const brand = await createBrand({ db: fx.db }, ctx(), { nameEn: "Dior", nameFa: null });
      const updated = await updateBrand({ db: fx.db }, ctx(), brand.id, { nameEn: "Christian Dior", nameFa: "دیور" });
      expect(updated).toMatchObject({ nameEn: "Christian Dior", nameFa: "دیور" });
      const [row] = await fx.q("SELECT search_text FROM brands WHERE id = $1", [brand.id]);
      expect(row!.search_text).toBe("christian dior دیور");
      const [event] = await audit("brand.update");
      expect(event!.change_summary).toEqual({ nameEn: { from: "Dior", to: "Christian Dior" }, nameFa: { from: null, to: "دیور" } });
    });

    it("rebuilds the search text of the perfumes that reference a renamed brand", async () => {
      const brandId = await fx.brand("Dior");
      const perfume = await fx.perfume({ brandId, nameEn: "Sauvage", nameFa: "ساواژ" });
      await updateBrand({ db: fx.db }, ctx(), brandId, { nameEn: "Maison Dior", nameFa: null });
      const [row] = await fx.q("SELECT search_text FROM perfumes WHERE id = $1", [perfume.id]);
      expect(row!.search_text).toContain("maison dior");
      expect(row!.search_text).toContain("sauvage");
    });

    it("rejects a duplicate name and an unknown brand", async () => {
      await fx.brand("Chanel");
      const dior = await createBrand({ db: fx.db }, ctx(), { nameEn: "Dior", nameFa: null });
      const duplicate = await rejection(updateBrand({ db: fx.db }, ctx(), dior.id, { nameEn: " CHANEL ", nameFa: null }));
      expect(duplicate.data.code).toBe("duplicate_name");
      const missing = await rejection(updateBrand({ db: fx.db }, ctx(), "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b", { nameEn: "X", nameFa: null }));
      expect(missing.statusCode).toBe(404);
      expect(await audit("brand.update")).toHaveLength(0);
    });
  });

  describe("delete", () => {
    it("removes an unreferenced brand and audits it", async () => {
      const brand = await createBrand({ db: fx.db }, ctx(), { nameEn: "Dior", nameFa: null });
      await deleteBrand({ db: fx.db }, ctx(), brand.id);
      expect(await fx.q("SELECT 1 FROM brands")).toHaveLength(0);
      const [event] = await audit("brand.delete");
      expect(event).toMatchObject({ entity_id: brand.id, outcome: "success" });
    });

    it("answers 409 in_use for a referenced brand and keeps it, with no audit event", async () => {
      const brandId = await fx.brand("Dior");
      await fx.perfume({ brandId, status: "draft" });
      const error = await rejection(deleteBrand({ db: fx.db }, ctx(), brandId));
      expect(error.statusCode).toBe(409);
      expect(error.data.code).toBe("in_use");
      expect(await fx.q("SELECT 1 FROM brands")).toHaveLength(1);
      expect(await audit("brand.delete")).toHaveLength(0);
    });

    it("answers 404 for an unknown brand", async () => {
      const error = await rejection(deleteBrand({ db: fx.db }, ctx(), "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"));
      expect(error.statusCode).toBe(404);
    });
  });

  describe("options", () => {
    it("filters by text, limits, and resolves selected ids", async () => {
      const ids = [await fx.brand("Dior"), await fx.brand("Chanel"), await fx.brand("Chloe")];
      const byText = await brandOptions({ db: fx.db }, { q: "ch", limit: 50 });
      expect(byText.items.map((b) => b.nameEn)).toEqual(["Chanel", "Chloe"]);
      expect((await brandOptions({ db: fx.db }, { limit: 2 })).items).toHaveLength(2);
      const byIds = await brandOptions({ db: fx.db }, { ids: [ids[0]!], limit: 50 });
      expect(byIds.items.map((b) => b.id)).toEqual([ids[0]]);
      expect(Object.keys(byIds.items[0]!).sort()).toEqual(["id", "imageUrl", "nameEn", "nameFa"]);
    });
  });

  describe("images", () => {
    const BASE = "https://media.test/perfume-public";
    let storage: MemoryStorage;
    const deps = () => ({ db: fx.db, storage, mediaBaseUrl: BASE });
    const png = () => sharp({ create: { width: 90, height: 60, channels: 3, background: "navy" } }).png().toBuffer();
    const upload = async (by = actorUserId, purpose: "brand" | "scent-note" = "brand") =>
      (await uploadStagedImage({ db: fx.db, storage }, { userId: by }, { purpose, body: await png() })).id;
    const withImage = (mediaObjectId: string, nameEn = "Dior") => ({ nameEn, nameFa: null, imageMediaObjectId: mediaObjectId, imageAltFa: "لوگو", imageAltEn: "Logo" });
    const media = async (id: string) => (await fx.q("SELECT * FROM media_objects WHERE id = $1", [id]))[0]!;

    beforeEach(() => {
      storage = new MemoryStorage();
    });

    it("attaches a staged upload on create: promoted to the public bucket, private copy removed, shown on the row", async () => {
      const id = await upload();
      const stagingKey = (await media(id)).object_key as string;
      const brand = await createBrand(deps(), ctx(), withImage(id));

      const row = await media(id);
      expect(row.bucket).toBe("public");
      expect(row.object_key).toMatch(/^images\/[0-9a-f-]{36}\.png$/);
      expect(storage.has("public", row.object_key as string)).toBe(true);
      expect(storage.has("private", stagingKey)).toBe(false);
      expect(brand.image).toEqual({ mediaObjectId: id, url: `${BASE}/${row.object_key}`, width: 90, height: 60, altFa: "لوگو", altEn: "Logo" });
      const [stored] = await fx.q("SELECT image_media_object_id, image_alt_fa, image_alt_en FROM brands WHERE id = $1", [brand.id]);
      expect(stored).toMatchObject({ image_media_object_id: id, image_alt_fa: "لوگو", image_alt_en: "Logo" });
    });

    it("shows the image in the list, and a brand without one has image null", async () => {
      await createBrand(deps(), ctx(), withImage(await upload(), "Dior"));
      await createBrand(deps(), ctx(), { nameEn: "Chanel", nameFa: null });
      const items = (await listAdminBrands(deps(), { page: 1 })).items;
      expect(items.map((b) => [b.nameEn, b.image === null])).toEqual([["Chanel", true], ["Dior", false]]);
    });

    it("refuses another admin's upload, a wrong purpose and an unknown id with media_invalid, creating nothing", async () => {
      const other = await fx.user();
      for (const id of [await upload(other), await upload(actorUserId, "scent-note"), "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"]) {
        const error = await rejection(createBrand(deps(), ctx(), withImage(id)));
        expect([error.statusCode, error.data.code]).toEqual([422, "media_invalid"]);
      }
      expect(await fx.q("SELECT 1 FROM brands")).toHaveLength(0);
    });

    it("refuses an upload that is already another brand's image", async () => {
      const id = await upload();
      await createBrand(deps(), ctx(), withImage(id, "First"));
      const error = await rejection(createBrand(deps(), ctx(), withImage(id, "Second")));
      expect(error.data.code).toBe("media_invalid");
    });

    it("keeps the image on a re-save, updating only the alt text, and promotes nothing again", async () => {
      const id = await upload();
      const brand = await createBrand(deps(), ctx(), withImage(id));
      const keyBefore = (await media(id)).object_key;
      const updated = await updateBrand(deps(), ctx(), brand.id, { ...withImage(id), imageAltEn: "New logo" });
      expect(updated.image).toMatchObject({ mediaObjectId: id, altEn: "New logo" });
      expect((await media(id)).object_key).toBe(keyBefore);
    });

    it("leaves the image alone when an update omits it, replaces it with a new upload, and removes it with null", async () => {
      const first = await upload();
      const brand = await createBrand(deps(), ctx(), withImage(first));
      expect((await updateBrand(deps(), ctx(), brand.id, { nameEn: "Dior 2", nameFa: null })).image?.mediaObjectId).toBe(first);

      const second = await upload();
      expect((await updateBrand(deps(), ctx(), brand.id, withImage(second, "Dior 2"))).image?.mediaObjectId).toBe(second);
      expect((await media(second)).bucket).toBe("public");
      expect((await media(first)).bucket).toBe("public"); // detached only; media-gc removes it later

      expect((await updateBrand(deps(), ctx(), brand.id, { nameEn: "Dior 2", nameFa: null, imageMediaObjectId: null })).image).toBeNull();
      const [stored] = await fx.q("SELECT image_media_object_id, image_alt_fa FROM brands WHERE id = $1", [brand.id]);
      expect(stored).toMatchObject({ image_media_object_id: null, image_alt_fa: null });
    });

    it("rolls everything back when the audit event cannot be written after promotion", async () => {
      const id = await upload();
      const before = await media(id);
      await expect(createBrand(deps(), { actorUserId: "00000000-0000-0000-0000-000000000000" }, withImage(id))).rejects.toThrow();
      expect(await fx.q("SELECT 1 FROM brands")).toHaveLength(0);
      expect((await media(id)).bucket).toBe(before.bucket);
      expect(storage.has("private", before.object_key as string)).toBe(true);
    });
  });
});
