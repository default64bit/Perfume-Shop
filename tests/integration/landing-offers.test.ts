// @vitest-environment node
import { beforeEach, expect, it } from "vitest";
import { buildOffersSection } from "../../server/services/landing-offers.service";
import { createPromotion } from "../../server/services/admin-promotions.service";
import { promotionCreateSchema } from "../../shared/schemas/admin-promotions";
import { dbSuite, MEDIA_BASE, useCatalogFixtures } from "./support/catalog-fixtures";

// Landing Offers (promotions spec "Landing Offers"): which active Promotions the ticker and banners list.
const NOW = new Date("2026-06-01T12:00:00.000Z");
const minute = (n: number) => new Date(NOW.getTime() + n * 60_000).toISOString();

dbSuite("landing offers section", () => {
  const fx = useCatalogFixtures();
  let actorId: string;
  let brandId: string;
  let sizeId: string;
  const offers = () => buildOffersSection({ db: fx.db, mediaBaseUrl: MEDIA_BASE, now: () => NOW });
  const promote = (over: Record<string, unknown> = {}) =>
    createPromotion(
      { db: fx.db, now: () => NOW },
      { actorUserId: actorId },
      promotionCreateSchema.parse({ titleFa: "فا", titleEn: "En", percentage: 20, startsAt: minute(-10), endsAt: minute(60), enabled: true, showInMarquee: true, showAsBanner: true, ...over }),
    );

  beforeEach(async () => {
    actorId = await fx.user();
    brandId = await fx.brand("House", "خانه");
    sizeId = await fx.size(10, true);
    await fx.perfume({ brandId, prices: [[sizeId, 1000]] });
  });

  it("is empty when no Promotion has a display switch on", async () => {
    await promote({ showInMarquee: false, showAsBanner: false });
    expect(await offers()).toEqual({ ticker: [], banners: [] });
  });

  it("splits Promotions by switch and drops disabled, scheduled and ended ones", async () => {
    const both = await promote({ titleEn: "Both" });
    const tickerOnly = await promote({ titleEn: "Ticker", showAsBanner: false, percentage: 10 });
    await promote({ titleEn: "Off", enabled: false });
    await promote({ titleEn: "Later", startsAt: minute(5) });
    await promote({ titleEn: "Over", startsAt: minute(-100), endsAt: minute(-1) });
    const { ticker, banners } = await offers();
    expect(ticker.map((offer) => offer.id)).toEqual([both.id, tickerOnly.id]);
    expect(banners.map((offer) => offer.id)).toEqual([both.id]);
  });

  it("orders by percentage, then soonest end, then id, and caps each list at ten", async () => {
    const low = await promote({ percentage: 10 });
    const later = await promote({ percentage: 30, endsAt: minute(90) });
    const sooner = await promote({ percentage: 30, endsAt: minute(30) });
    expect((await offers()).ticker.map((offer) => offer.id)).toEqual([sooner.id, later.id, low.id]);
    for (let i = 0; i < 12; i++) await promote({ percentage: 40 });
    const { ticker, banners } = await offers();
    expect(ticker).toHaveLength(10);
    expect(banners).toHaveLength(10);
  });

  it("omits a Promotion whose target the shop would list no perfume for", async () => {
    const otherBrand = await fx.brand("Empty", "خالی");
    const hasPerfumes = await promote({ target: { kind: "brand", ids: [brandId] } });
    await promote({ target: { kind: "brand", ids: [otherBrand] } });
    await fx.perfume({ brandId: otherBrand, status: "draft", prices: [[sizeId, 1000]] });
    expect((await offers()).ticker.map((offer) => offer.id)).toEqual([hasPerfumes.id]);
  });

  it("omits a Promotion covering only perfumes the shop does not list (no image or no enabled-size price)", async () => {
    const lonelyBrand = await fx.brand("Lonely", "تنها");
    await fx.perfume({ brandId: lonelyBrand, image: false, prices: [[sizeId, 1000]] });
    await fx.perfume({ brandId: lonelyBrand });
    await promote({ target: { kind: "brand", ids: [lonelyBrand] } });
    expect(await offers()).toEqual({ ticker: [], banners: [] });
  });

  it("carries the subtitle only when set", async () => {
    await promote({ subtitleFa: "زیر", subtitleEn: "Sub" });
    const { banners } = await offers();
    expect(banners[0]).toMatchObject({ subtitle: { fa: "زیر", en: "Sub" }, image: null, percentage: 20 });
  });
});
