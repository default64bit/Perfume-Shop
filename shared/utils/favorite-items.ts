import type { FavoriteItem, FavoriteItemsResponse } from "../schemas/favorites";

/** What an infinite query holds for the Favorites page: the batches in order, and the cursors that fetched them. */
export interface FavoriteItemsCache {
  pages: FavoriteItemsResponse[];
  pageParams: unknown[];
}

/** Every item of every batch, each perfume once, in the order shown (newest favorite first). */
export function flattenItems(data: FavoriteItemsCache | undefined): FavoriteItem[] {
  const seen = new Set<string>();
  return (data?.pages ?? []).flatMap((page) => page.items).filter((item) => !seen.has(item.perfumeId) && seen.add(item.perfumeId));
}

/** The cache without one perfume, batch boundaries and cursors untouched (the optimistic Remove). */
export function withoutItem(data: FavoriteItemsCache, perfumeId: string): FavoriteItemsCache {
  return { ...data, pages: data.pages.map((page) => ({ ...page, items: page.items.filter((item) => item.perfumeId !== perfumeId) })) };
}

/**
 * The cache with a removed item put back where it was (the rollback of a failed Remove): into the
 * batch whose range its favorited-at falls in, so other optimistic changes made meanwhile stay.
 * Does nothing if the perfume is already there.
 */
export function withItemRestored(data: FavoriteItemsCache, item: FavoriteItem): FavoriteItemsCache {
  if (data.pages.some((page) => page.items.some((candidate) => candidate.perfumeId === item.perfumeId))) return data;
  if (data.pages.length === 0) return data;
  const newestFirst = (a: FavoriteItem, b: FavoriteItem) => (a.favoritedAt === b.favoritedAt ? (a.perfumeId < b.perfumeId ? 1 : -1) : a.favoritedAt < b.favoritedAt ? 1 : -1);
  // The item belongs in the last batch that starts with something newer than it (on a boundary, the
  // end of the earlier batch); an item newer than everything goes to the first batch.
  let target = 0;
  data.pages.forEach((page, index) => {
    if (page.items.length > 0 && newestFirst(page.items[0]!, item) < 0) target = index;
  });
  return {
    ...data,
    pages: data.pages.map((page, index) => (index === target ? { ...page, items: [...page.items, item].sort(newestFirst) } : page)),
  };
}

/** Where focus goes after the row at `index` was removed from a list that now has `remaining` rows: the next row, else the previous, else nowhere (the heading). */
export function focusAfterRemoval(index: number, remaining: number): number | null {
  if (remaining <= 0) return null;
  return Math.min(index, remaining - 1);
}
