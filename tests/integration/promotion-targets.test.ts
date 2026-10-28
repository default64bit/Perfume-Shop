// @vitest-environment node
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { deleteBrand } from "../../server/services/admin-brands.service";
import { createPromotion, previewPromotionMatches } from "../../server/services/admin-promotions.service";
import { uploadStagedImage } from "../../server/services/admin-media.service";
import { checkCart } from "../../server/services/catalog-cart-check.service";
import { getPerfumeDetail } from "../../server/services/catalog-detail.service";
import { listPerfumes } from "../../server/services/catalog-list.service";
import { getCatalogMenu } from "../../server/services/catalog-menu.service";
import { listFavoriteItems } from "../../server/services/favorites.service";
import { perfumeCards } from "../../server/services/perfume-cards";
import { buildSearchSuggestions } from "../../server/services/search-suggestions.service";
import { occasionService, scentNoteService } from "../../server/services/admin-taxonomy.service";
import { LANDING_SECTIONS } from "../../shared/schemas/landing";
import { promotionCreateSchema, promotionPreviewSchema } from "../../shared/schemas/admin-promotions";
import { buildPerfumeJsonLd } from "../../shared/utils/perfume-jsonld";
import { encodeCatalogCursor } from "../../server/utils/catalog-cursor";
import { MemoryStorage } from "./support/memory-storage";
import { dbSuite, MEDIA_BASE, useCatalogFixtures } from "./support/catalog-fixtures";

const NOW = new Date("2026-06-01T12:00:00.000Z");
const minute = (n: number) => new Date(NOW.getTime() + n * 60_000);
const iso = (date: Date) => date.toISOString();
const rejection = async (promise: Promise<unknown>) => (await promise.then(() => null, (error: unknown) => error)) as { statusCode?: number; data?: { code?: string } };

dbSuite("promotion targets and the other prices", () => {
  const fx = useCatalogFixtures();
  let actorId: string;
  let houseId: string;
  let otherId: string;
  let size10: string;
  let size30: string;

  const deps = () => ({ db: fx.db, now: () => NOW });
  const ctx = () => ({ actorUserId: actorId });
  const create = (over: Record<string, unknown> = {}) =>
    createPromotion(deps(), ctx(), promotionCreateSchema.parse({
      titleFa: "بهار",
      titleEn: "Spring",
      percentage: 50,
      startsAt: iso(minute(-10)),
      endsAt: iso(minute(60)),
      enabled: true,
      ...over,
    }));
  const shop = (query: Record<string, unknown> = {}, cursor?: string, now = NOW) => listPerfumes({ db: fx.db, mediaBaseUrl: MEDIA_BASE, query, cursor, now });

  beforeEach(async () => {
    actorId = await fx.user();
    houseId = await fx.brand("House", "خانه");
    otherId = await fx.brand("Other", "دیگر");
    size10 = await fx.size(10, true);
    size30 = await fx.size(30, true);
  });

  describe("who it applies to", () => {
    it("promotes only a published perfume that matches, and keeps the same winner rules", async () => {
      const rose = await fx.note("Rose", "گل");
      const night = await fx.occasion("Night", "شب");
      const women = await fx.perfume({ brandId: houseId, nameEn: "Rose Oud", nameFa: "عود گل", gender: "women", temperature: "warm", notes: [rose], occasions: [night], prices: [[size10, 100_000], [size30, 300_000]] });
      const unisex = await fx.perfume({ brandId: houseId, gender: "both", temperature: "cold", prices: [[size10, 200_000]] });
      const men = await fx.perfume({ brandId: otherId, gender: "men", temperature: "warm", prices: [[size10, 200_000]] });
      const archived = await fx.perfume({ brandId: houseId, status: "archived", gender: "women", temperature: "warm", prices: [[size10, 100_000]] });
      const draft = await fx.perfume({ brandId: houseId, status: "draft", gender: "women", temperature: "warm", prices: [[size10, 100_000]] });
      await fx.perfume({ brandId: houseId, availability: "unavailable", gender: "women", temperature: "warm", prices: [[size10, 80_000]] });

      await create({ titleEn: "House", percentage: 20, target: { kind: "brand", ids: [houseId] } });
      const priced = async (slug: string) => (await getPerfumeDetail({ db: fx.db, mediaBaseUrl: MEDIA_BASE, slug, now: NOW })).promotion?.percentage ?? null;
      expect(await priced(women.slug)).toBe(20);
      expect(await priced(unisex.slug)).toBe(20);
      expect(await priced(men.slug)).toBeNull();

      await create({ titleEn: "Stronger", percentage: 40, target: { kind: "perfume", ids: [women.id] } });
      expect(await priced(women.slug)).toBe(40);
      expect(await priced(unisex.slug)).toBe(20);

      const gender = await create({ titleEn: "Women", percentage: 10, target: { kind: "gender", value: "women" } });
      expect(await priced(unisex.slug)).toBe(20);
      expect(await priced(men.slug)).toBeNull();
      await create({ titleEn: "Unisex", percentage: 15, target: { kind: "gender", value: "both" } });
      expect(await priced(unisex.slug)).toBe(20);
      expect(await priced(women.slug)).toBe(40);
      await create({ titleEn: "Cold", percentage: 25, target: { kind: "temperature", value: "cold" } });
      expect(await priced(unisex.slug)).toBe(25);
      await create({ titleEn: "Rose", percentage: 30, target: { kind: "note", ids: [rose] } });
      expect(await priced(women.slug)).toBe(40);
      await create({ titleEn: "Night", percentage: 35, target: { kind: "occasion", ids: [night] } });
      expect(await priced(women.slug)).toBe(40);

      const cards = await shop();
      const roseCard = cards.items.find((item) => item.id === women.id);
      expect(roseCard).toMatchObject({ fromPriceToman: 60_000, listFromPriceToman: 100_000, promotionPercentage: 40 });
      expect(cards.items.find((item) => item.id === archived.id)).toBeUndefined();
      expect(cards.items.find((item) => item.id === draft.id)).toBeUndefined();
      expect(gender.id).toEqual(expect.any(String));
    });

    it("counts published perfumes, including unavailable ones, without saving", async () => {
      const rose = await fx.note("Rose", "گل");
      await fx.perfume({ brandId: houseId, availability: "unavailable", notes: [rose], prices: [[size10, 100_000]] });
      await fx.perfume({ brandId: houseId, status: "archived", notes: [rose], prices: [[size10, 100_000]] });
      await fx.perfume({ brandId: houseId, status: "draft", notes: [rose], prices: [[size10, 100_000]] });
      await fx.perfume({ brandId: otherId, notes: [rose], prices: [[size10, 100_000]] });
      const before = await fx.q("SELECT count(*)::int AS n FROM promotions");
      const count = await previewPromotionMatches(deps(), { target: { kind: "note", ids: [rose] } });
      expect(count).toEqual({ count: 2 });
      expect(await fx.q("SELECT count(*)::int AS n FROM promotions")).toEqual(before);
      expect(promotionPreviewSchema.safeParse({ target: { kind: "perfume", ids: Array.from({ length: 51 }, () => "0190a000-0000-7000-8000-000000000001") } }).success).toBe(false);
      expect(promotionCreateSchema.safeParse({ titleFa: "بهار", titleEn: "Spring", percentage: 10, startsAt: iso(minute(-1)), endsAt: iso(minute(1)), target: { kind: "brand", ids: [houseId], value: "women" } }).success).toBe(false);
    });

    it("rejects one subtitle, records both names, and does not show Offers from a switch alone", async () => {
      const base = { titleFa: "بهار", titleEn: "Spring", percentage: 10, startsAt: iso(minute(-1)), endsAt: iso(minute(1)), enabled: true };
      expect(promotionCreateSchema.safeParse({ ...base, subtitleFa: "فقط", subtitleEn: "" }).success).toBe(false);
      expect(promotionCreateSchema.safeParse({ ...base, subtitleFa: "ز", subtitleEn: "x".repeat(121) }).success).toBe(false);
      const created = await create({ titleEn: "House", target: { kind: "brand", ids: [houseId] }, subtitleFa: "زیر", subtitleEn: "Sub", showInMarquee: true });
      const [event] = await fx.q("SELECT change_summary FROM admin_audit_events WHERE entity_id = $1", [created.id]);
      expect(event.change_summary).toMatchObject({
        subtitleFa: "زیر",
        subtitleEn: "Sub",
        imageSet: false,
        imageAltFa: null,
        imageAltEn: null,
        targetKind: "brand",
        targets: [{ fa: "خانه", en: "House" }],
        showInMarquee: true,
        showAsBanner: false,
      });
      expect(LANDING_SECTIONS).not.toContain("offers");
      await fx.q("UPDATE brands SET name_en = 'Renamed' WHERE id = $1", [houseId]);
      const [again] = await fx.q("SELECT change_summary FROM admin_audit_events WHERE entity_id = $1", [created.id]);
      expect(again.change_summary.targets).toEqual([{ fa: "خانه", en: "House" }]);
    });

    it("attaches an optional image without the About crop and requires both alt texts", async () => {
      expect(promotionCreateSchema.safeParse({
        titleFa: "بهار", titleEn: "Spring", percentage: 10, startsAt: iso(minute(-1)), endsAt: iso(minute(1)),
        imageMediaObjectId: "0190a000-0000-7000-8000-000000000099", imageAltFa: "فقط",
      }).success).toBe(false);
      const storage = new MemoryStorage();
      const body = await sharp({ create: { width: 1500, height: 800, channels: 3, background: "navy" } }).png().toBuffer();
      const mediaId = (await uploadStagedImage({ db: fx.db, storage }, { userId: actorId }, { purpose: "promotion", body })).id;
      const created = await createPromotion({ db: fx.db, storage, now: () => NOW }, ctx(), promotionCreateSchema.parse({
        titleFa: "بهار", titleEn: "Spring", percentage: 10, startsAt: iso(minute(-1)), endsAt: iso(minute(1)),
        imageMediaObjectId: mediaId, imageAltFa: "تصویر", imageAltEn: "Picture",
      }));
      const [row] = await fx.q("SELECT image_alt_fa, image_alt_en, width FROM promotions JOIN media_objects ON media_objects.id = promotions.image_media_object_id WHERE promotions.id = $1", [created.id]);
      expect(row).toMatchObject({ image_alt_fa: "تصویر", image_alt_en: "Picture", width: 1500 });
      const [event] = await fx.q("SELECT change_summary FROM admin_audit_events WHERE entity_id = $1", [created.id]);
      expect(event.change_summary).toMatchObject({ imageSet: true, imageAltFa: "تصویر", imageAltEn: "Picture", targetKind: "all", targets: [] });
    });

    it("refuses to delete a brand, note, or occasion a Promotion still targets, and counts that use", async () => {
      const rose = await fx.note("Rose", "گل");
      const night = await fx.occasion("Night", "شب");
      await create({ titleEn: "House", target: { kind: "brand", ids: [houseId] } });
      await create({ titleEn: "Rose", target: { kind: "note", ids: [rose] } });
      await create({ titleEn: "Night", target: { kind: "occasion", ids: [night] } });
      const brand = await fx.q("SELECT (SELECT count(*)::int FROM perfumes WHERE brand_id = $1) + (SELECT count(*)::int FROM promotion_targets WHERE brand_id = $1) AS n", [houseId]);
      expect(brand[0].n).toBe(1);
      expect((await scentNoteService.list({ db: fx.db }, { page: 1 })).items.find((row) => row.id === rose)?.perfumeCount).toBe(1);
      expect((await occasionService.list({ db: fx.db }, { page: 1 })).items.find((row) => row.id === night)?.perfumeCount).toBe(1);
      expect((await rejection(deleteBrand({ db: fx.db }, ctx(), houseId))).data?.code).toBe("in_use");
      expect((await rejection(scentNoteService.remove({ db: fx.db }, ctx(), rose))).data?.code).toBe("in_use");
      expect((await rejection(occasionService.remove({ db: fx.db }, ctx(), night))).data?.code).toBe("in_use");
      expect(await fx.q("SELECT id FROM brands WHERE id = $1", [houseId])).toHaveLength(1);
    });
  });

  describe("the other prices", () => {
    it("prices the filter, the price sorts, and From from the promoted price of the size that won", async () => {
      const dear = await fx.perfume({ brandId: houseId, nameEn: "Dear", prices: [[size10, 200_000], [size30, 400_000]] });
      const plain = await fx.perfume({ brandId: otherId, nameEn: "Plain", prices: [[size10, 150_000]] });
      await create({ target: { kind: "perfume", ids: [dear.id] } });
      const cheap = await shop({ sort: "cheapest" });
      expect(cheap.items.map((item) => item.id)).toEqual([dear.id, plain.id]);
      expect(cheap.items[0]).toMatchObject({ fromPriceToman: 100_000, listFromPriceToman: 200_000, promotionPercentage: 50 });
      const expensive = await shop({ sort: "expensive" });
      expect(expensive.items[0]!.id).toBe(dear.id);
      const capped = await shop({ priceMax: "120000" });
      expect(capped.items.map((item) => item.id)).toEqual([dear.id]);
      const sized = await shop({ size: "30", priceMax: "150000" });
      expect(sized.items.map((item) => item.id)).toEqual([]);
      const sizedHit = await shop({ size: "30", priceMax: "200000" });
      expect(sizedHit.items.map((item) => item.id)).toEqual([dear.id]);
      expect(sizedHit.items[0]).toMatchObject({ fromPriceToman: 200_000, listFromPriceToman: 400_000, sizeMl: 30 });
    });

    it("keeps later batches on the first instant and reprices an old or pre-promotion cursor now", async () => {
      const low = await fx.perfume({ brandId: houseId, prices: [[size10, 100_000]] });
      const high = await fx.perfume({ brandId: otherId, prices: [[size10, 200_000]] });
      const cursor = encodeCatalogCursor({ sort: "cheapest", keys: [100_000], slug: low.slug, at: iso(NOW) });
      await create({ target: { kind: "perfume", ids: [high.id] }, startsAt: iso(minute(1)) });
      const frozen = await shop({ sort: "cheapest" }, cursor, minute(2));
      expect(frozen.items.map((item) => [item.id, item.fromPriceToman])).toEqual([[high.id, 200_000]]);
      const stale = encodeCatalogCursor({ sort: "cheapest", keys: [100_000], slug: low.slug, at: iso(minute(-11)) });
      const repriced = await shop({ sort: "cheapest" }, stale, minute(2));
      expect(repriced.items.map((item) => [item.id, item.fromPriceToman])).toEqual([[high.id, 100_000]]);
      const legacy = encodeCatalogCursor({ sort: "cheapest", keys: [100_000], slug: low.slug });
      const asNow = await shop({ sort: "cheapest" }, legacy, minute(2));
      expect(asNow.items.map((item) => [item.id, item.fromPriceToman])).toEqual([[high.id, 100_000]]);
    });

    it("shows the same promoted price on cards, favorites, suggestions, the menu, the dialog's detail, and the cart check", async () => {
      const oud = await fx.perfume({ brandId: houseId, nameEn: "Oud Royal", nameFa: "عود شاهانه", prices: [[size10, 200_000], [size30, 400_000]] });
      await create({ target: { kind: "brand", ids: [houseId] }, startsAt: "2020-01-01T00:00:00.000Z", endsAt: "2028-01-01T00:00:00.000Z" });
      const at = NOW;
      expect((await perfumeCards(fx.db, [oud.id], MEDIA_BASE, at))[0]).toMatchObject({ fromPriceToman: 100_000, listFromPriceToman: 200_000, promotionPercentage: 50 });
      const userId = await fx.user();
      await fx.q("INSERT INTO favorites (user_id, perfume_id) VALUES ($1,$2)", [userId, oud.id]);
      expect((await listFavoriteItems({ db: fx.db, userId, mediaBaseUrl: MEDIA_BASE })).items[0]).toMatchObject({ fromPriceToman: 100_000, listFromPriceToman: 200_000, promotionPercentage: 50 });
      const suggestions = await buildSearchSuggestions({ db: fx.db, q: "oud", mediaBaseUrl: MEDIA_BASE });
      expect(suggestions.perfumes[0]).toMatchObject({ id: oud.id, fromPriceToman: 100_000, promotionPercentage: 50 });
      const menu = await getCatalogMenu({ db: fx.db, ranking: { top: async () => [oud.id] }, mediaBaseUrl: MEDIA_BASE, locale: "en" });
      expect(menu.popular[0]).toMatchObject({ fromPriceToman: 100_000, listFromPriceToman: 200_000, promotionPercentage: 50 });
      const detail = await getPerfumeDetail({ db: fx.db, mediaBaseUrl: MEDIA_BASE, slug: oud.slug, now: at });
      expect(detail.sizes[0]).toEqual({ ml: 10, priceToman: 100_000, listPriceToman: 200_000 });
      const ld = buildPerfumeJsonLd(detail, "en", "https://shop.test/perfume/oud");
      expect(JSON.stringify(ld)).not.toContain("priceValidUntil");
      expect(JSON.stringify(ld)).not.toContain("%");
      expect((ld.offers as { lowPrice: number }).lowPrice).toBe(1_000_000);
      const checked = await checkCart(fx.db, [{ perfumeId: oud.id, sizeMl: 10 }], at);
      expect(checked.lines[0]).toMatchObject({ status: "ok", priceToman: 100_000, listPriceToman: 200_000, promotionPercentage: 50 });
    });
  });
});
