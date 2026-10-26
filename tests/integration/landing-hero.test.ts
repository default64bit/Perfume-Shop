// @vitest-environment node
import { beforeEach, expect, it } from "vitest";
import { buildHeroSection } from "../../server/services/landing-hero.service";
import { emptyPopularRanking, type PopularRanking } from "../../server/services/popular-ranking";
import { dbSuite, MEDIA_BASE, useCatalogFixtures } from "./support/catalog-fixtures";

const ranking = (ids: string[]): PopularRanking => ({ top: async (limit) => ids.slice(0, limit) });
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

dbSuite("landing hero section", () => {
  const fx = useCatalogFixtures();
  let sizeId: string;
  let brandId: string;
  const hero = (rank: PopularRanking = emptyPopularRanking) => buildHeroSection({ db: fx.db, ranking: rank, mediaBaseUrl: MEDIA_BASE });
  const make = (minutes: number, extra: Partial<Parameters<typeof fx.perfume>[0]> = {}) =>
    fx.perfume({ brandId, prices: [[sizeId, 100_000]], publishedAt: minutesAgo(minutes), ...extra });

  beforeEach(async () => {
    sizeId = await fx.size(50, true);
    brandId = await fx.brand("House");
  });

  it("is empty for an empty catalog", async () => {
    expect(await hero()).toEqual({ slides: [] });
  });

  it("lists Popular perfumes first, in rank order, then fills with the newest published not already listed", async () => {
    const all = [];
    for (let i = 0; i < 12; i++) all.push(await make(100 - i)); // later index = newer
    const [oldest, , third] = [all[0]!, all[1]!, all[2]!];
    const { slides } = await hero(ranking([oldest.id, third.id]));
    expect(slides.map((s) => s.slug)).toEqual([
      oldest.slug,
      third.slug,
      ...[11, 10, 9, 8, 7, 6, 5, 4].map((i) => all[i]!.slug), // newest eight, none repeated
    ]);
    expect(slides).toHaveLength(10);
  });

  it("does not fill when ten perfumes are Popular and caps at ten", async () => {
    const all = [];
    for (let i = 0; i < 12; i++) all.push(await make(100 - i));
    const ids = all.slice(0, 11).map((p) => p.id);
    const { slides } = await hero(ranking(ids));
    expect(slides.map((s) => s.slug)).toEqual(all.slice(0, 10).map((p) => p.slug));
  });

  it("uses only the newest published perfumes when nothing is Popular, newest first with slug as the tie-break", async () => {
    const when = minutesAgo(5);
    const b = await make(0, { publishedAt: when });
    const a = await make(0, { publishedAt: when });
    const newest = await make(1);
    const older = await make(10);
    const tied = [a.slug, b.slug].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
    expect((await hero()).slides.map((s) => s.slug)).toEqual([newest.slug, ...tied, older.slug]);
  });

  it("never shows drafts or archived perfumes, even when the ranking returns them", async () => {
    const live = await make(5);
    const draft = await make(4, { status: "draft" });
    const archived = await make(3, { status: "archived" });
    const { slides } = await hero(ranking([draft.id, archived.id, live.id]));
    expect(slides.map((s) => s.slug)).toEqual([live.slug]);
  });

  it("shows a published unavailable perfume flagged unavailable with its lowest enabled price", async () => {
    const disabled = await fx.size(100, false);
    const p = await fx.perfume({ brandId, availability: "unavailable", prices: [[sizeId, 250_000], [disabled, 90_000]] });
    const [slide] = (await hero(ranking([p.id]))).slides;
    expect(slide).toMatchObject({ slug: p.slug, unavailable: true, fromPriceToman: 250_000 });
    expect(slide!.image.url).toBe(`${MEDIA_BASE}/perfumes/${p.slug}.webp`);
    expect(slide!.name).toEqual({ fa: "P-fa", en: "P-en" });
  });

  it("skips a perfume that has no image or no enabled price and fills from the newest instead", async () => {
    const noImage = await make(10, { image: false });
    const noPrice = await fx.perfume({ brandId, publishedAt: minutesAgo(9) });
    const good = await make(8);
    const { slides } = await hero(ranking([noImage.id, noPrice.id]));
    expect(slides.map((s) => s.slug)).toEqual([good.slug]);
  });
});
