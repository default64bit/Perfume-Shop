import { z } from "zod";
import { perfumeCardSchema } from "./perfume-card";

/** Every batch holds exactly this many perfumes except the last; the client cannot choose a limit. */
export const CATALOG_PAGE_SIZE = 24;
/** A card shows at most this many scent notes per locale. */
export const CARD_NOTES_LIMIT = 2;

const bilingual = z.object({ fa: z.string(), en: z.string() });

/**
 * A shop grid card (shop-page spec "Product card payload"): the shared card plus the brand, up to
 * two note names per locale, and the selected size. `fromPriceToman` is the lowest enabled-size
 * price, or the price of `sizeMl` when a valid `size` was requested (then `sizeMl` is set).
 */
export const shopPerfumeCardSchema = perfumeCardSchema.extend({
  brand: bilingual,
  notes: z.object({
    fa: z.array(z.string()).max(CARD_NOTES_LIMIT),
    en: z.array(z.string()).max(CARD_NOTES_LIMIT),
  }),
  sizeMl: z.number().int().positive().nullable(),
});
export type ShopPerfumeCard = z.infer<typeof shopPerfumeCardSchema>;

export const catalogListPageSchema = z.object({
  items: z.array(shopPerfumeCardSchema).max(CATALOG_PAGE_SIZE),
  /** An opaque keyset cursor for the next batch, or null when this was the last one. */
  nextCursor: z.string().nullable(),
  /**
   * Brand, note and occasion ids in the request that match no entity. They were ignored (catalog-browsing
   * "Filters and sorting are reflected in the URL"), so the page can rewrite its URL without them.
   */
  unknownIds: z.array(z.string()),
});
export type CatalogListPage = z.infer<typeof catalogListPageSchema>;
