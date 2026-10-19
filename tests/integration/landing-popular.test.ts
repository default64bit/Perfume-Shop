// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { buildPopularItems } from "../../server/services/landing-popular.service";
import { emptyPopularRanking, type PopularRanking } from "../../server/services/popular-ranking";
import type { PopularFilter } from "../../shared/schemas/popular";
import { dbSuite, MEDIA_BASE, useCatalogFixtures } from "./support/catalog-fixtures";

// A ranking that ignores the filter on purpose: the service must still enforce the tab semantics.
const ranking = (ids: string[]) => {
  const top = vi.fn(async (limit: number, _filter?: PopularFilter) => ids.slice(0, limit));
  return { top } satisfies PopularRanking;
};

dbSuite("landing Popular tab", () => {
  const fx = useCatalogFixtures();
  let brandId: string;
  let sizeId: string;
  const make = (extra: Partial<Parameters<typeof fx.perfume>[0]> = {}) => fx.perfume({ brandId, prices: [[sizeId, 120_000]], ...extra });
  const tab = (rank: PopularRanking, filter: PopularFilter) => buildPopularItems({ db: fx.db, ranking: rank, filter, mediaBaseUrl: MEDIA_BASE });

  beforeEach(async () => {
    brandId = await fx.brand("House");
    sizeId = await fx.size(50, true);
  });

  it("is empty when nothing is Popular, and never pads with unranked perfumes", async () => {
    await make();
    await make();
    expect(await tab(emptyPopularRanking, { gender: "women" })).toEqual({ items: [] });
    const one = await make();
    expect((await tab(ranking([one.id]), { gender: "women" })).items.map((i) => i.slug)).toEqual([one.slug]);
  });

  it("asks the ranking for seven perfumes with the tab's filter", async () => {
    const rank = ranking([]);
    await tab(rank, { temperature: "cold" });
    expect(rank.top).toHaveBeenCalledWith(7, { temperature: "cold" });
  });

  it("lists women and both on the Women tab, men and both on the Men tab, in rank order", async () => {
    const w = await make({ gender: "women" });
    const m = await make({ gender: "men" });
    const b = await make({ gender: "both" });
    const rank = ranking([m.id, b.id, w.id]);
    expect((await tab(rank, { gender: "women" })).items.map((i) => i.slug)).toEqual([b.slug, w.slug]);
    expect((await tab(rank, { gender: "men" })).items.map((i) => i.slug)).toEqual([m.slug, b.slug]);
  });

  it("matches temperature exactly on the Cold and Warm tabs", async () => {
    const cold = await make({ temperature: "cold" });
    const warm = await make({ temperature: "warm" });
    const rank = ranking([warm.id, cold.id]);
    expect((await tab(rank, { temperature: "cold" })).items.map((i) => i.slug)).toEqual([cold.slug]);
    expect((await tab(rank, { temperature: "warm" })).items.map((i) => i.slug)).toEqual([warm.slug]);
  });

  it("caps at seven, keeping rank order", async () => {
    const live = [];
    for (let i = 0; i < 9; i++) live.push(await make({ gender: "women" }));
    const { items } = await tab(ranking(live.map((p) => p.id)), { gender: "women" });
    expect(items.map((i) => i.slug)).toEqual(live.slice(0, 7).map((p) => p.slug));
  });

  it("never shows drafts or archived perfumes, even if the ranking returns them, and does not back-fill", async () => {
    const live = await make({ gender: "women" });
    const draft = await make({ gender: "women", status: "draft" });
    const archived = await make({ gender: "women", status: "archived" });
    const { items } = await tab(ranking([draft.id, archived.id, live.id]), { gender: "women" });
    expect(items.map((i) => i.slug)).toEqual([live.slug]);
  });

  it("shows a published unavailable perfume flagged, with its lowest enabled price", async () => {
    const p = await fx.perfume({ brandId, availability: "unavailable", prices: [[sizeId, 310_000]] });
    const [item] = (await tab(ranking([p.id]), { gender: "women" })).items;
    expect(item).toMatchObject({ id: p.id, slug: p.slug, unavailable: true, fromPriceToman: 310_000 });
  });
});
