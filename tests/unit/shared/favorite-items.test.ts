// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { FavoriteItem } from "~~/shared/schemas/favorites";
import { flattenItems, focusAfterRemoval, withItemRestored, withoutItem, type FavoriteItemsCache } from "~~/shared/utils/favorite-items";

const item = (n: number): FavoriteItem => ({
  perfumeId: `p${String(n).padStart(2, "0")}`,
  state: "listed",
  slug: `perfume-${n}`,
  name: { fa: `عطر ${n}`, en: `Perfume ${n}` },
  image: null,
  fromPriceToman: 100_000 + n,
  listFromPriceToman: 100_000 + n,
  promotionPercentage: null,
  // A larger n is an older favorite.
  favoritedAt: new Date(Date.UTC(2026, 9, 23, 12, 0) - n * 60_000).toISOString(),
});
const cache = (...pages: number[][]): FavoriteItemsCache => ({
  pages: pages.map((ns, i) => ({ items: ns.map(item), nextCursor: i < pages.length - 1 ? `c${i}` : null })),
  pageParams: pages.map((_, i) => (i === 0 ? undefined : `c${i - 1}`)),
});
const ids = (data: FavoriteItemsCache) => data.pages.map((page) => page.items.map((i) => i.perfumeId));

describe("flattenItems", () => {
  it("lists every batch in order, each perfume once, and nothing for no data", () => {
    expect(flattenItems(cache([1, 2], [3, 4])).map((i) => i.perfumeId)).toEqual(["p01", "p02", "p03", "p04"]);
    expect(flattenItems(cache([1, 2], [2, 3])).map((i) => i.perfumeId)).toEqual(["p01", "p02", "p03"]);
    expect(flattenItems(undefined)).toEqual([]);
  });
});

describe("withoutItem", () => {
  it("removes one perfume and keeps the batches and their cursors", () => {
    const next = withoutItem(cache([1, 2], [3, 4]), "p02");
    expect(ids(next)).toEqual([["p01"], ["p03", "p04"]]);
    expect(next.pages.map((page) => page.nextCursor)).toEqual(["c0", null]);
    expect(next.pageParams).toEqual([undefined, "c0"]);
  });

  it("changes nothing for a perfume that is not listed", () => {
    expect(ids(withoutItem(cache([1, 2]), "p99"))).toEqual([["p01", "p02"]]);
  });

  it("does not mutate what it was given", () => {
    const original = cache([1, 2]);
    withoutItem(original, "p01");
    expect(ids(original)).toEqual([["p01", "p02"]]);
  });
});

describe("withItemRestored", () => {
  it("puts a removed item back in its place within the same batch", () => {
    const original = cache([1, 2, 3], [4, 5]);
    expect(ids(withItemRestored(withoutItem(original, "p02"), item(2)))).toEqual(ids(original));
  });

  it("puts items back on either side of a batch boundary", () => {
    const original = cache([1, 2], [3, 4]);
    const restored = withItemRestored(withoutItem(original, "p03"), item(3));
    // On a boundary the item goes to the end of the earlier batch.
    expect(ids(restored)).toEqual([["p01", "p02", "p03"], ["p04"]]);
    const last = withItemRestored(withoutItem(original, "p02"), item(2));
    expect(ids(last)).toEqual([["p01", "p02"], ["p03", "p04"]]);
  });

  it("keeps other removals made meanwhile", () => {
    const original = cache([1, 2, 3, 4]);
    const removedTwo = withoutItem(withoutItem(original, "p02"), "p03");
    expect(ids(withItemRestored(removedTwo, item(3)))).toEqual([["p01", "p03", "p04"]]);
  });

  it("does nothing when the perfume is already there or there is no batch", () => {
    const original = cache([1, 2]);
    expect(withItemRestored(original, item(2))).toBe(original);
    const empty: FavoriteItemsCache = { pages: [], pageParams: [] };
    expect(withItemRestored(empty, item(1))).toBe(empty);
  });

  it("restores into an emptied only batch", () => {
    const emptied = withoutItem(cache([1]), "p01");
    expect(ids(withItemRestored(emptied, item(1)))).toEqual([["p01"]]);
  });
});

describe("focusAfterRemoval", () => {
  it.each([
    [0, 3, 0],
    [1, 2, 1],
    [2, 2, 1],
    [4, 1, 0],
  ])("after removing row %s from a list left with %s rows, focus goes to row %s", (index, remaining, expected) => {
    expect(focusAfterRemoval(index, remaining)).toBe(expected);
  });

  it("goes to the heading (null) when nothing is left", () => {
    expect(focusAfterRemoval(0, 0)).toBeNull();
  });
});
