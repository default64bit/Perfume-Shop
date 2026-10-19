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
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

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
      expect(Object.keys(byIds.items[0]!).sort()).toEqual(["id", "nameEn", "nameFa"]);
    });
  });
});
