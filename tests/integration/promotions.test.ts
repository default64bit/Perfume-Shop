// @vitest-environment node
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { createPromotion, listAdminPromotions } from "../../server/services/admin-promotions.service";
import { getPerfumeDetail } from "../../server/services/catalog-detail.service";
import { listPerfumes } from "../../server/services/catalog-list.service";
import { unitPriceSql } from "../../server/services/promotion-pricing";
import { promotionCreateSchema } from "../../shared/schemas/admin-promotions";
import { unitPriceOf } from "../../shared/utils/promotion-price";
import { dbSuite, MEDIA_BASE, useCatalogFixtures } from "./support/catalog-fixtures";

// All-products Promotions (promotions spec): the admin creates one, the shop card and the product
// page show the promoted price, and the winner is the highest percentage, then the soonest end,
// then the lowest id. The end instant does not apply. The pure price and its SQL twin agree with
// the same worked examples.
const NOW = new Date("2026-06-01T12:00:00.000Z");
const hour = (n: number) => new Date(NOW.getTime() + n * 3_600_000);
const iso = (date: Date) => date.toISOString();

dbSuite("all-products promotions", () => {
  const fx = useCatalogFixtures();
  let actorId: string;
  let brandId: string;
  let size10: string;
  let size30: string;

  const deps = () => ({ db: fx.db, now: () => NOW });
  const ctx = () => ({ actorUserId: actorId });
  const create = (over: Record<string, unknown> = {}) =>
    createPromotion(deps(), ctx(), promotionCreateSchema.parse({
      titleFa: "بهار",
      titleEn: "Spring",
      percentage: 30,
      startsAt: iso(hour(-2)),
      endsAt: iso(hour(10)),
      enabled: true,
      ...over,
    }));
  const shop = () => listPerfumes({ db: fx.db, mediaBaseUrl: MEDIA_BASE, query: {}, now: NOW });
  const page = (slug: string) => getPerfumeDetail({ db: fx.db, mediaBaseUrl: MEDIA_BASE, slug, now: NOW });

  beforeEach(async () => {
    actorId = await fx.user();
    brandId = await fx.brand("House", "خانه");
    size10 = await fx.size(10, true);
    size30 = await fx.size(30, true);
  });

  describe("the price", () => {
    it("rounds the markdown down, and the SQL twin does the same", async () => {
      expect(unitPriceOf(200_000, 30)).toBe(140_000);
      expect(unitPriceOf(100_001, 1)).toBe(99_001);
      const via = async (list: number, percentage: number) => {
        const result = await fx.db.execute<{ unit: string }>(sql`SELECT ${unitPriceSql(sql`${list}::bigint`, sql`${percentage}::int`)}::bigint AS unit`);
        const rows = "rows" in result ? result.rows : result;
        return Number(rows[0]!.unit);
      };
      expect(await via(200_000, 30)).toBe(140_000);
      expect(await via(100_001, 1)).toBe(99_001);
    });

    it("prices every enabled size of a published perfume and leaves a draft and an archived perfume unlisted", async () => {
      await create();
      const published = await fx.perfume({ brandId, gender: "women", temperature: "warm", prices: [[size10, 100_000], [size30, 200_000]] });
      await fx.perfume({ brandId, status: "draft", gender: "women", temperature: "warm", prices: [[size10, 100_000]] });
      await fx.perfume({ brandId, status: "archived", gender: "women", temperature: "warm", prices: [[size10, 100_000]] });
      const cards = await shop();
      expect(cards.items.map((item) => item.slug)).toEqual([published.slug]);
      expect(cards.items[0]).toMatchObject({ fromPriceToman: 70_000, listFromPriceToman: 100_000, promotionPercentage: 30 });
      const detail = await page(published.slug);
      expect(detail.promotion).toEqual({ id: expect.any(String), percentage: 30 });
      expect(detail.sizes).toEqual([
        { ml: 10, priceToman: 70_000, listPriceToman: 100_000 },
        { ml: 30, priceToman: 140_000, listPriceToman: 200_000 },
      ]);
    });

    it("lets the highest percentage win, then the soonest end, then the lowest id", async () => {
      const perfume = await fx.perfume({ brandId, gender: "women", temperature: "warm", prices: [[size10, 200_000]] });
      const low = await create({ titleEn: "Low", percentage: 20, endsAt: iso(hour(2)) });
      const high = await create({ titleEn: "High", percentage: 30, endsAt: iso(hour(20)) });
      expect((await page(perfume.slug)).promotion?.id).toBe(high.id);
      expect((await shop()).items[0]).toMatchObject({ fromPriceToman: 140_000, listFromPriceToman: 200_000, promotionPercentage: 30 });

      await fx.q("DELETE FROM promotions");
      const sooner = await create({ titleEn: "Soon", percentage: 20, endsAt: iso(hour(2)) });
      await create({ titleEn: "Later", percentage: 20, endsAt: iso(hour(8)) });
      expect((await page(perfume.slug)).promotion?.id).toBe(sooner.id);

      await fx.q("DELETE FROM promotions");
      const first = await create({ titleEn: "First", percentage: 20, endsAt: iso(hour(4)) });
      const second = await create({ titleEn: "Second", percentage: 20, endsAt: iso(hour(4)) });
      expect(first.id < second.id).toBe(true);
      expect((await page(perfume.slug)).promotion?.id).toBe(first.id);
      expect(low.id).not.toBe(high.id);
    });

    it("does not apply a Promotion whose end is the evaluation instant, or one that is disabled or not started", async () => {
      const perfume = await fx.perfume({ brandId, gender: "women", temperature: "warm", prices: [[size10, 200_000]] });
      await create({ endsAt: iso(NOW) });
      await create({ enabled: false, endsAt: iso(hour(5)) });
      await create({ startsAt: iso(hour(1)), endsAt: iso(hour(5)), percentage: 40 });
      expect((await page(perfume.slug)).promotion).toBeNull();
      expect((await shop()).items[0]).toMatchObject({ fromPriceToman: 200_000, listFromPriceToman: 200_000, promotionPercentage: null });
    });
  });

  describe("the admin list", () => {
    it("returns the row, derives the status, pages by 20, and audits the create", async () => {
      const created = await create({ titleFa: "بهار", titleEn: "Spring", percentage: 15 });
      expect(created).toMatchObject({
        title: { fa: "بهار", en: "Spring" },
        percentage: 15,
        target: { kind: "all", count: 0, value: null },
        status: "active",
        enabled: true,
      });
      const scheduled = await create({ titleFa: "بعدا", titleEn: "Later", startsAt: iso(hour(2)), endsAt: iso(hour(4)) });
      const ended = await create({ titleFa: "گذشته", titleEn: "Past", startsAt: iso(hour(-5)), endsAt: iso(hour(-1)) });
      const disabled = await create({ titleFa: "خاموش", titleEn: "Off", enabled: false });
      const listed = await listAdminPromotions(deps(), { page: 1 });
      expect(listed.pageSize).toBe(20);
      expect(listed.items.find((row) => row.id === scheduled.id)?.status).toBe("scheduled");
      expect(listed.items.find((row) => row.id === ended.id)?.status).toBe("ended");
      expect(listed.items.find((row) => row.id === disabled.id)?.status).toBe("disabled");
      expect((await listAdminPromotions(deps(), { page: 1, q: "spr" })).items.map((row) => row.id)).toEqual([created.id]);
      expect((await listAdminPromotions(deps(), { page: 1, q: "بهار" })).items.map((row) => row.id)).toEqual([created.id]);
      expect((await listAdminPromotions(deps(), { page: 1, status: "disabled" })).items.map((row) => row.id)).toEqual([disabled.id]);
      expect((await listAdminPromotions(deps(), { page: 1, status: "scheduled" })).items.map((row) => row.id)).toEqual([scheduled.id]);

      const [event] = await fx.q("SELECT action, entity_type, entity_id, actor_user_id, outcome, change_summary FROM admin_audit_events WHERE entity_id = $1", [created.id]);
      expect(event).toMatchObject({ action: "promotion.create", entity_type: "promotion", entity_id: created.id, actor_user_id: actorId, outcome: "success" });
      expect(event.change_summary).toMatchObject({ titleFa: "بهار", titleEn: "Spring", percentage: 15, enabled: true, targetKind: "all" });

      for (let i = 0; i < 18; i += 1) await create({ titleEn: `More ${i}`, titleFa: `بیشتر ${i}` });
      const page2 = await listAdminPromotions(deps(), { page: 2 });
      expect(page2.total).toBe(22);
      expect(page2.items).toHaveLength(2);
    });

    it("rejects an empty title, a percentage outside 1 to 99, and a window that does not run forward", () => {
      const base = { titleFa: "بهار", titleEn: "Spring", percentage: 20, startsAt: iso(hour(-1)), endsAt: iso(hour(1)), enabled: true };
      expect(promotionCreateSchema.safeParse({ ...base, titleFa: "  " }).success).toBe(false);
      expect(promotionCreateSchema.safeParse({ ...base, percentage: 0 }).success).toBe(false);
      expect(promotionCreateSchema.safeParse({ ...base, percentage: 100 }).success).toBe(false);
      expect(promotionCreateSchema.safeParse({ ...base, endsAt: base.startsAt }).success).toBe(false);
    });
  });
});
