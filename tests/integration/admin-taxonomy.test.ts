// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { DomainError } from "../../server/utils/domain-errors";
import { occasionService, scentNoteService } from "../../server/services/admin-taxonomy.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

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
      expect(Object.keys(byIds.items[0]!).sort()).toEqual(["id", "nameEn", "nameFa"]);
    });
  });
});
