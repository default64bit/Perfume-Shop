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
