// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listFavoriteItems } from "../../server/services/favorites.service";
import { dbSuite, MEDIA_BASE, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the Favorites page read (profile spec "Favorite perfumes").
dbSuite("favorites items", () => {
  // Several tests seed dozens of perfumes through the fixtures, which is slow when the machine is busy.
  vi.setConfig({ testTimeout: 30_000 });
  const fx = useCatalogFixtures();
  let brandId: string;
  let enabled: string;
  let disabledSize: string;
  beforeEach(async () => {
    brandId = await fx.brand("House");
    enabled = await fx.size(50, true);
    disabledSize = await fx.size(100, false);
  });

  const make = (extra: Partial<Parameters<typeof fx.perfume>[0]> = {}) => fx.perfume({ brandId, prices: [[enabled, 150_000]], ...extra });
  const favorite = (userId: string, perfumeId: string, at: Date | string = new Date()) => fx.q("INSERT INTO favorites (user_id, perfume_id, created_at) VALUES ($1,$2,$3)", [userId, perfumeId, at]);
  const unfavorite = (userId: string, perfumeId: string) => fx.q("DELETE FROM favorites WHERE user_id = $1 AND perfume_id = $2", [userId, perfumeId]);
  const items = (userId: string, cursor?: string) => listFavoriteItems({ db: fx.db, userId, cursor, mediaBaseUrl: MEDIA_BASE });
  const at = (minutes: number) => new Date(Date.UTC(2026, 9, 23, 12, 0, 0) + minutes * 60_000);
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string; fieldErrors?: unknown } }) => error);

  describe("an item", () => {
    it("carries both locale names, the slug, the image, the lowest enabled-size price, the time and the state", async () => {
      const userId = await fx.user();
      const p = await make({ nameFa: "عود شب", nameEn: "Night Oud", prices: [[enabled, 150_000], [disabledSize, 90_000]] });
      await favorite(userId, p.id, at(0));
      const page = await items(userId);
      expect(page.nextCursor).toBeNull();
      expect(page.items).toEqual([
        {
          perfumeId: p.id,
          state: "listed",
          slug: p.slug,
          name: { fa: "عود شب", en: "Night Oud" },
          image: { url: `${MEDIA_BASE}/perfumes/${p.slug}.webp`, alt: { fa: "a-fa", en: "a-en" }, width: 600, height: 800 },
          fromPriceToman: 150_000,
          listFromPriceToman: 150_000,
          promotionPercentage: null,
          favoritedAt: at(0).toISOString(),
        },
      ]);
    });

    it("uses the lowest enabled-size price and ignores a cheaper disabled size", async () => {
      const userId = await fx.user();
      const second = await fx.size(30, true);
      const p = await make({ prices: [[enabled, 150_000], [second, 80_000], [disabledSize, 10_000]] });
      await favorite(userId, p.id);
      expect((await items(userId)).items[0]!.fromPriceToman).toBe(80_000);
    });

    it("marks a published, complete perfume that is marked unavailable as unavailable, still linked and priced", async () => {
      const userId = await fx.user();
      const p = await make({ availability: "unavailable" });
      await favorite(userId, p.id);
      expect((await items(userId)).items[0]).toMatchObject({ state: "unavailable", slug: p.slug, fromPriceToman: 150_000 });
    });
  });

  describe("states", () => {
    it.each([
      ["an archived perfume", { status: "archived" as const }],
      ["a draft (unpublished) perfume", { status: "draft" as const }],
      ["a published perfume without an image", { image: false }],
      ["a published perfume without any price", { prices: [] }],
      ["a published perfume whose only price is for a disabled size", { prices: [] as Array<[string, number]>, onlyDisabled: true }],
    ])("shows %s as archived: named, not linked, without a price", async (_label, options) => {
      const userId = await fx.user();
      const { onlyDisabled, ...rest } = options as Record<string, unknown> & { onlyDisabled?: boolean };
      const p = await make({ nameFa: "قدیمی", nameEn: "Old Scent", ...(rest as object) });
      if (onlyDisabled) await fx.q("INSERT INTO perfume_size_prices (perfume_id, bottle_size_id, price_toman) VALUES ($1,$2,$3)", [p.id, disabledSize, 70_000]);
      await favorite(userId, p.id);
      const [item] = (await items(userId)).items;
      expect(item).toMatchObject({ perfumeId: p.id, state: "archived", slug: null, name: { fa: "قدیمی", en: "Old Scent" }, fromPriceToman: null });
    });

    it("keeps the retained favorite of an archived perfume, with its photo when it has one", async () => {
      const userId = await fx.user();
      const p = await make();
      await favorite(userId, p.id);
      await fx.q("UPDATE perfumes SET status = 'archived', published_at = NULL WHERE id = $1", [p.id]);
      const [item] = (await items(userId)).items;
      expect(item!.state).toBe("archived");
      expect(item!.slug).toBeNull();
      expect(item!.image).toMatchObject({ url: `${MEDIA_BASE}/perfumes/${p.slug}.webp` });
    });

    it("has no image for an archived perfume that never had one", async () => {
      const userId = await fx.user();
      const p = await make({ status: "draft", image: false });
      await favorite(userId, p.id);
      expect((await items(userId)).items[0]!.image).toBeNull();
    });

    it("turns an archived favorite back into a normal listed one when the perfume is republished", async () => {
      const userId = await fx.user();
      const p = await make();
      await favorite(userId, p.id);
      await fx.q("UPDATE perfumes SET status = 'archived', published_at = NULL WHERE id = $1", [p.id]);
      expect((await items(userId)).items[0]!.state).toBe("archived");
      await fx.q("UPDATE perfumes SET status = 'published', published_at = now() WHERE id = $1", [p.id]);
      expect((await items(userId)).items[0]).toMatchObject({ state: "listed", slug: p.slug, fromPriceToman: 150_000 });
    });

    it("falls back to the other language when a name is missing", async () => {
      const userId = await fx.user();
      const p = await make({ status: "draft" });
      await fx.q("UPDATE perfumes SET name_fa = NULL, name_en = 'Only English' WHERE id = $1", [p.id]);
      await favorite(userId, p.id);
      expect((await items(userId)).items[0]!.name).toEqual({ fa: "Only English", en: "Only English" });
    });
  });

  describe("order and paging", () => {
    it("lists the most recently favorited first, breaking ties by perfume id", async () => {
      const userId = await fx.user();
      const [a, b, c, d] = [await make(), await make(), await make(), await make()];
      await favorite(userId, a.id, at(1));
      await favorite(userId, b.id, at(3));
      await favorite(userId, c.id, at(2));
      await favorite(userId, d.id, at(3));
      const expectedTie = [b.id, d.id].sort().reverse();
      expect((await items(userId)).items.map((item) => item.perfumeId)).toEqual([...expectedTie, c.id, a.id]);
    });

    async function seed(userId: string, n: number) {
      const ids: string[] = [];
      for (let i = 0; i < n; i += 1) {
        const p = await make();
        await favorite(userId, p.id, at(i));
        ids.push(p.id);
      }
      return ids;
    }

    it("returns 20 per batch with a cursor and the rest after it, newest first and without repeats", async () => {
      const userId = await fx.user();
      const ids = await seed(userId, 45);
      const first = await items(userId);
      expect(first.items).toHaveLength(20);
      expect(first.nextCursor).toEqual(expect.any(String));
      const second = await items(userId, first.nextCursor!);
      const third = await items(userId, second.nextCursor!);
      expect([first.items.length, second.items.length, third.items.length]).toEqual([20, 20, 5]);
      expect(third.nextCursor).toBeNull();
      const all = [...first.items, ...second.items, ...third.items].map((item) => item.perfumeId);
      expect(all).toEqual([...ids].reverse());
      expect(new Set(all).size).toBe(45);
    });

    it("has no cursor for exactly 20 favorites", async () => {
      const userId = await fx.user();
      await seed(userId, 20);
      const page = await items(userId);
      expect(page.items).toHaveLength(20);
      expect(page.nextCursor).toBeNull();
    });

    it("stays stable while favorites are added and removed between batches", async () => {
      const userId = await fx.user();
      const ids = await seed(userId, 45);
      const first = await items(userId);
      // After the first batch: a newer favorite arrives, a not-yet-seen one is removed, a seen one is removed.
      const fresh = await make();
      await favorite(userId, fresh.id, at(100));
      await unfavorite(userId, ids[10]!);
      await unfavorite(userId, ids[40]!);
      const second = await items(userId, first.nextCursor!);
      const third = await items(userId, second.nextCursor!);
      const seen = [...first.items, ...second.items, ...third.items].map((item) => item.perfumeId);
      expect(seen).toEqual([...ids].reverse().filter((id) => id !== ids[10]));
      expect(seen).not.toContain(fresh.id);
      expect(new Set(seen).size).toBe(seen.length);
      expect((await items(userId)).items[0]!.perfumeId).toBe(fresh.id);
    });

    it("pages correctly through favorites that share a millisecond and differ only in microseconds", async () => {
      const userId = await fx.user();
      const ids: string[] = [];
      for (let i = 0; i < 25; i += 1) {
        const p = await make();
        await favorite(userId, p.id, `2026-10-23 10:00:00.${String(123_000 + i * 7).padStart(6, "0")}+00`);
        ids.push(p.id);
      }
      const first = await items(userId);
      const second = await items(userId, first.nextCursor!);
      expect([...first.items, ...second.items].map((item) => item.perfumeId)).toEqual([...ids].reverse());
    });

    it("pages through favorites with identical timestamps without repeats or gaps", async () => {
      const userId = await fx.user();
      const ids: string[] = [];
      for (let i = 0; i < 30; i += 1) {
        const p = await make();
        await favorite(userId, p.id, at(0));
        ids.push(p.id);
      }
      const first = await items(userId);
      const second = await items(userId, first.nextCursor!);
      const all = [...first.items, ...second.items].map((item) => item.perfumeId);
      expect(all).toEqual([...ids].sort().reverse());
    });

    it("mixes listed, unavailable and archived items in one ordered list", async () => {
      const userId = await fx.user();
      const listed = await make();
      const archived = await make({ status: "archived" });
      const unavailable = await make({ availability: "unavailable" });
      await favorite(userId, listed.id, at(1));
      await favorite(userId, archived.id, at(2));
      await favorite(userId, unavailable.id, at(3));
      expect((await items(userId)).items.map((item) => item.state)).toEqual(["unavailable", "archived", "listed"]);
    });
  });

  describe("ownership and input", () => {
    it("never returns another user's favorites, even with a cursor taken from their list", async () => {
      const [mine, theirs] = [await fx.user(), await fx.user()];
      const myPerfume = await make();
      await favorite(mine, myPerfume.id, at(0));
      const theirIds: string[] = [];
      for (let i = 0; i < 30; i += 1) {
        const p = await make();
        await favorite(theirs, p.id, at(i));
        theirIds.push(p.id);
      }
      const theirFirst = await items(theirs);
      const withForeignCursor = await items(mine, theirFirst.nextCursor!);
      expect(withForeignCursor.items.every((item) => item.perfumeId === myPerfume.id)).toBe(true);
      expect((await items(mine)).items.map((item) => item.perfumeId)).toEqual([myPerfume.id]);
    });

    it("is empty for a user with no favorites", async () => {
      expect(await items(await fx.user())).toEqual({ items: [], nextCursor: null });
    });

    it("rejects a malformed or forged cursor with 400 naming the cursor", async () => {
      const userId = await fx.user();
      for (const cursor of ["!!!", "bm9wZQ", Buffer.from(JSON.stringify({ v: 1, t: "x", i: "y" })).toString("base64url")]) {
        expect(await failure(items(userId, cursor)), cursor).toMatchObject({ statusCode: 400, data: { code: "validation_failed", fieldErrors: { cursor: ["invalid"] } } });
      }
    });

    it("does not accept a wallet history cursor", async () => {
      const { encodeWalletCursor } = await import("../../server/utils/wallet-cursor");
      const userId = await fx.user();
      const token = encodeWalletCursor({ createdAt: "2026-10-23T12:00:00.000000Z", id: "0190a000-0000-7000-8000-000000000001" });
      expect(await failure(items(userId, token))).toMatchObject({ statusCode: 400 });
    });
  });
});
