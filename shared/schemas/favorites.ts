import { z } from "zod";

/** Most perfume ids one favorites lookup may carry (a page of cards, never a catalog). */
export const FAVORITE_LOOKUP_MAX = 24;

export const perfumeIdParamSchema = z.object({ perfumeId: z.string().uuid() });

/** `?ids=<uuid>,<uuid>`: 1 to 24 distinct perfume ids. */
export const favoriteLookupQuerySchema = z.object({
  ids: z
    .string()
    .transform((value) => [...new Set(value.split(",").map((id) => id.trim()).filter(Boolean))])
    .pipe(z.array(z.string().uuid()).min(1).max(FAVORITE_LOOKUP_MAX)),
});

export const favoriteLookupResultSchema = z.object({ favoriteIds: z.array(z.string()) });
export type FavoriteLookupResult = z.infer<typeof favoriteLookupResultSchema>;

/** Favorites per batch on the Favorites page (profile spec: batches of 20 with a "Show more" button). */
export const FAVORITE_ITEMS_PAGE_SIZE = 20;

/** `GET /api/v1/me/favorites/items?cursor=`: the only input; the user is always the session's own. */
export const favoriteItemsQuerySchema = z.object({
  cursor: z
    .string()
    .max(1024)
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
});

/**
 * `listed`: shown in the public catalog. `unavailable`: also shown, but marked unavailable.
 * `archived`: not shown in the public catalog (archived, unpublished or incomplete): named, not linked.
 */
export type FavoriteItemState = "listed" | "unavailable" | "archived";

export interface FavoriteItem {
  perfumeId: string;
  state: FavoriteItemState;
  /** Null for an archived perfume: it has no page to link to. */
  slug: string | null;
  name: { fa: string; en: string };
  /** The perfume's photo when it has one (an archived perfume may still show it, dimmed). */
  image: { url: string; alt: { fa: string; en: string }; width: number; height: number } | null;
  /** The price the shopper pays for the lowest enabled size; null for an archived perfume. */
  fromPriceToman: number | null;
  /** The list price of the size that produced `fromPriceToman`; null when there is no price. */
  listFromPriceToman: number | null;
  /** The winning Promotion's percentage, or null when nothing is promoted or there is no price. */
  promotionPercentage: number | null;
  favoritedAt: string;
}

export interface FavoriteItemsResponse {
  items: FavoriteItem[];
  nextCursor: string | null;
}
