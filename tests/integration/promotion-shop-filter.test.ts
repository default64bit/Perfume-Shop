// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { createPromotion } from "../../server/services/admin-promotions.service";
import { listPerfumes } from "../../server/services/catalog-list.service";
import { promotionCreateSchema } from "../../shared/schemas/admin-promotions";
import { dbSuite, MEDIA_BASE, useCatalogFixtures } from "./support/catalog-fixtures";

// The shop opened on one Promotion (promotions spec "Catalog prices, filter, and cursor"): the filter is
// target membership, not "this Promotion wins the price"; it combines with the other filters; a Promotion
// that is not live is dropped and every perfume is listed, with the reason in the page.
const NOW = new Date("2026-06-01T12:00:00.000Z");
const minute = (n: number) => new Date(NOW.getTime() + n * 60_000);
const iso = (date: Date) => date.toISOString();

dbSuite("the shop opened on one Promotion", () => {
  const fx = useCatalogFixtures();
  let actorId: string;
  let houseId: string;
  let otherId: string;
  let size10: string;

  const make = (over: Record<string, unknown> = {}) =>
    createPromotion({ db: fx.db, now: () => NOW }, { actorUserId: actorId }, promotionCreateSchema.parse({ titleFa: "بهار", titleEn: "Spring", percentage: 10, startsAt: iso(minute(-10)), endsAt: iso(minute(60)), enabled: true, ...over }));
  const shop = (query: Record<string, unknown>) => listPerfumes({ db: fx.db, mediaBaseUrl: MEDIA_BASE, query, now: NOW });
  const slugs = (page: { items: { slug: string }[] }) => page.items.map((item) => item.slug).sort();

  beforeEach(async () => {
    actorId = await fx.user();
    houseId = await fx.brand("House", "خانه");
    otherId = await fx.brand("Other", "دیگر");
    size10 = await fx.size(10, true);
  });

  it("lists exactly the perfumes among the Promotion's targets and names it for the chip", async () => {
    const inHouse = await fx.perfume({ brandId: houseId, prices: [[size10, 100_000]] });
    await fx.perfume({ brandId: otherId, prices: [[size10, 100_000]] });
    const promotion = await make({ titleEn: "House sale", titleFa: "حراج خانه", target: { kind: "brand", ids: [houseId] } });
    const page = await shop({ promotion: promotion.id });
    expect(slugs(page)).toEqual([inHouse.slug]);
    expect(page).toMatchObject({ promotion: { id: promotion.id, title: { fa: "حراج خانه", en: "House sale" } }, promotionUnavailable: false });
  });

  it("means membership, not winning: a better Promotion still prices the perfume, the filter keeps it", async () => {
    const inHouse = await fx.perfume({ brandId: houseId, prices: [[size10, 100_000]] });
    await fx.perfume({ brandId: otherId, prices: [[size10, 100_000]] });
    const weak = await make({ percentage: 10, target: { kind: "brand", ids: [houseId] } });
    await make({ percentage: 50, titleEn: "Everything" }); // wins on every perfume
    const page = await shop({ promotion: weak.id });
    expect(slugs(page)).toEqual([inHouse.slug]);
    expect(page.items[0]).toMatchObject({ promotionPercentage: 50, fromPriceToman: 50_000 });
  });

  it("combines with the other filters", async () => {
    const women = await fx.perfume({ brandId: houseId, gender: "women", prices: [[size10, 100_000]] });
    await fx.perfume({ brandId: houseId, gender: "men", prices: [[size10, 100_000]] });
    await fx.perfume({ brandId: houseId, gender: "women", availability: "unavailable", prices: [[size10, 100_000]] });
    const promotion = await make({ target: { kind: "brand", ids: [houseId] } });
    const page = await shop({ promotion: promotion.id, gender: "women", available: "1" });
    expect(slugs(page)).toEqual([women.slug]);
  });

  it("covers every perfume for an all-products Promotion", async () => {
    const one = await fx.perfume({ brandId: houseId, prices: [[size10, 100_000]] });
    const two = await fx.perfume({ brandId: otherId, prices: [[size10, 100_000]] });
    const promotion = await make();
    expect(slugs(await shop({ promotion: promotion.id }))).toEqual([one.slug, two.slug].sort());
  });

  it("drops an unknown, disabled, scheduled or ended Promotion, lists everything and says so", async () => {
    const one = await fx.perfume({ brandId: houseId, prices: [[size10, 100_000]] });
    const two = await fx.perfume({ brandId: otherId, prices: [[size10, 100_000]] });
    const both = [one.slug, two.slug].sort();
    const disabled = await make({ enabled: false, target: { kind: "brand", ids: [houseId] } });
    const scheduled = await make({ startsAt: iso(minute(5)), endsAt: iso(minute(90)), target: { kind: "brand", ids: [houseId] } });
    const ended = await make({ startsAt: iso(minute(-90)), endsAt: iso(minute(-5)), target: { kind: "brand", ids: [houseId] } });
    for (const id of [disabled.id, scheduled.id, ended.id, "0190a000-0000-7000-8000-000000000001"]) {
      const page = await shop({ promotion: id });
      expect(slugs(page), id).toEqual(both);
      expect(page, id).toMatchObject({ promotion: null, promotionUnavailable: true });
    }
  });

  it("treats the window end as not live", async () => {
    await fx.perfume({ brandId: houseId, prices: [[size10, 100_000]] });
    const endsNow = await make({ startsAt: iso(minute(-30)), endsAt: iso(NOW) });
    expect(await shop({ promotion: endsNow.id })).toMatchObject({ promotionUnavailable: true });
  });

  it("ignores a malformed id without a notice", async () => {
    const one = await fx.perfume({ brandId: houseId, prices: [[size10, 100_000]] });
    const page = await shop({ promotion: "not-a-uuid" });
    expect(slugs(page)).toEqual([one.slug]);
    expect(page).toMatchObject({ promotion: null, promotionUnavailable: false });
  });
});
