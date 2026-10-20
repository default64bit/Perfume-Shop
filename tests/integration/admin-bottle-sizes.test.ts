// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { DomainError } from "../../server/utils/domain-errors";
import { createBottleSize, listAdminBottleSizes } from "../../server/services/admin-bottle-sizes.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

dbSuite("admin bottle sizes", () => {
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
    it("stages a disabled size and writes one audit event", async () => {
      const size = await createBottleSize({ db: fx.db }, ctx(), { sizeMl: 15 });
      expect(size).toMatchObject({ sizeMl: 15, enabled: false, pricedCount: 0 });
      const [row] = await fx.q("SELECT size_ml, enabled FROM bottle_sizes WHERE id = $1", [size.id]);
      expect(row).toMatchObject({ size_ml: 15, enabled: false });
      const [event] = await audit("bottle-size.create");
      expect(event).toMatchObject({ actor_user_id: actorUserId, entity_type: "bottle_size", entity_id: size.id, outcome: "success", correlation_id: "req-1" });
      expect(event!.change_summary).toEqual({ sizeMl: 15 });
    });

    it("rejects a duplicate size as a field error with no second row or audit event", async () => {
      await fx.size(50, true);
      const error = await rejection(createBottleSize({ db: fx.db }, ctx(), { sizeMl: 50 }));
      expect(error).toBeInstanceOf(DomainError);
      expect(error.statusCode).toBe(409);
      expect(error.data).toMatchObject({ code: "duplicate_size", fieldErrors: { sizeMl: ["duplicate_size"] } });
      expect(await fx.q("SELECT 1 FROM bottle_sizes")).toHaveLength(1);
      expect(await audit("bottle-size.create")).toHaveLength(0);
    });

    it("lets exactly one of two concurrent creates of the same size win", async () => {
      const results = await Promise.allSettled([createBottleSize({ db: fx.db }, ctx(), { sizeMl: 15 }), createBottleSize({ db: fx.db }, ctx(), { sizeMl: 15 })]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect(failed.reason.data.code).toBe("duplicate_size");
      expect(await fx.q("SELECT 1 FROM bottle_sizes")).toHaveLength(1);
    });
  });

  describe("list", () => {
    it("orders by millilitres and reports status and total", async () => {
      await fx.size(100, true);
      await fx.size(15, false);
      await fx.size(50, true);
      const result = await listAdminBottleSizes({ db: fx.db }, { page: 1 });
      expect(result).toMatchObject({ total: 3, page: 1, pageSize: 20 });
      expect(result.items.map((s) => [s.sizeMl, s.enabled])).toEqual([[15, false], [50, true], [100, true]]);
    });

    it("reports coverage of published perfumes and the drafts and archived ones that lack a price", async () => {
      const brandId = await fx.brand("Dior");
      const staged = await fx.size(15, false);
      const priced = await fx.perfume({ brandId, prices: [[staged, 90_000]] });
      await fx.perfume({ brandId, availability: "unavailable" }); // published, unavailable, no 15 ml price: counts as published
      await fx.perfume({ brandId, status: "draft" });
      await fx.perfume({ brandId, status: "draft", prices: [[staged, 80_000]] });
      await fx.perfume({ brandId, status: "archived" });
      expect(priced.id).toBeTruthy();
      const [row] = (await listAdminBottleSizes({ db: fx.db }, { page: 1 })).items;
      expect(row!.coverage).toEqual({ publishedTotal: 2, publishedPriced: 1, draftMissing: 1, archivedMissing: 1 });
      expect(row!.pricedCount).toBe(2);
      expect(row!.usage).toEqual({ prices: 2, orderLines: 0 });
    });

    it("pages by 20 and returns an empty page past the end with the real total", async () => {
      for (let ml = 1; ml <= 25; ml += 1) await fx.size(ml, false);
      const second = await listAdminBottleSizes({ db: fx.db }, { page: 2 });
      expect(second.items.map((s) => s.sizeMl)).toEqual([21, 22, 23, 24, 25]);
      expect(await listAdminBottleSizes({ db: fx.db }, { page: 9 })).toMatchObject({ items: [], total: 25, page: 9 });
    });

    it("is empty when no size exists", async () => {
      expect(await listAdminBottleSizes({ db: fx.db }, { page: 1 })).toMatchObject({ items: [], total: 0 });
    });
  });
});
