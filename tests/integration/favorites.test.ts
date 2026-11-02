// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { addFavorite, favoritedAmong, removeFavorite } from "../../server/services/favorites.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

dbSuite("favorites", () => {
  const fx = useCatalogFixtures();
  let brandId: string;
  const make = (extra: Partial<Parameters<typeof fx.perfume>[0]> = {}) => fx.perfume({ brandId, ...extra });
  const rows = async (userId: string) => (await fx.q("SELECT perfume_id FROM favorites WHERE user_id = $1", [userId])).map((r) => r.perfume_id as string);

  beforeEach(async () => {
    brandId = await fx.brand("House");
  });

  it("saves a published perfume as the user's favorite", async () => {
    const userId = await fx.user();
    const p = await make();
    await addFavorite({ db: fx.db, userId, perfumeId: p.id });
    expect(await rows(userId)).toEqual([p.id]);
  });

  it("is idempotent: saving twice keeps one row", async () => {
    const userId = await fx.user();
    const p = await make();
    await addFavorite({ db: fx.db, userId, perfumeId: p.id });
    await addFavorite({ db: fx.db, userId, perfumeId: p.id });
    expect(await rows(userId)).toEqual([p.id]);
  });

  it("allows a published unavailable perfume", async () => {
    const userId = await fx.user();
    const p = await make({ availability: "unavailable" });
    await addFavorite({ db: fx.db, userId, perfumeId: p.id });
    expect(await rows(userId)).toEqual([p.id]);
  });

  it.each(["draft", "archived"] as const)("refuses a %s perfume with a not-found error and saves nothing", async (status) => {
    const userId = await fx.user();
    const p = await make({ status });
    await expect(addFavorite({ db: fx.db, userId, perfumeId: p.id })).rejects.toMatchObject({ statusCode: 404, data: { code: "perfume_not_found" } });
    expect(await rows(userId)).toEqual([]);
  });

  it("refuses an unknown perfume id", async () => {
    const userId = await fx.user();
    await expect(addFavorite({ db: fx.db, userId, perfumeId: "00000000-0000-7000-8000-000000000000" })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("removes a favorite, idempotently, including for a perfume that was archived since", async () => {
    const userId = await fx.user();
    const p = await make();
    await addFavorite({ db: fx.db, userId, perfumeId: p.id });
    await fx.q("UPDATE perfumes SET status = 'archived', published_at = NULL WHERE id = $1", [p.id]);
    await removeFavorite({ db: fx.db, userId, perfumeId: p.id });
    await removeFavorite({ db: fx.db, userId, perfumeId: p.id });
    expect(await rows(userId)).toEqual([]);
  });

  it("never touches another user's favorites", async () => {
    const [a, b] = [await fx.user(), await fx.user()];
    const p = await make();
    await addFavorite({ db: fx.db, userId: a, perfumeId: p.id });
    await removeFavorite({ db: fx.db, userId: b, perfumeId: p.id });
    expect(await rows(a)).toEqual([p.id]);
  });

  describe("favoritedAmong", () => {
    it("returns only this user's favorites among the given ids", async () => {
      const [a, b] = [await fx.user(), await fx.user()];
      const [p1, p2, p3] = [await make(), await make(), await make()];
      await addFavorite({ db: fx.db, userId: a, perfumeId: p1.id });
      await addFavorite({ db: fx.db, userId: b, perfumeId: p2.id });
      expect((await favoritedAmong({ db: fx.db, userId: a, perfumeIds: [p1.id, p2.id, p3.id] })).sort()).toEqual([p1.id]);
    });

    it("answers empty for no ids", async () => {
      expect(await favoritedAmong({ db: fx.db, userId: await fx.user(), perfumeIds: [] })).toEqual([]);
    });
  });
});
