import { z } from "zod";
import { perfumeCardSchema } from "./perfume-card";

/** Every batch holds exactly this many perfumes except the last; the client cannot choose a limit. */
export const CATALOG_PAGE_SIZE = 24;
/** A card shows at most this many scent notes per locale. */
export const CARD_NOTES_LIMIT = 2;

const bilingual = z.object({ fa: z.string(), en: z.string() });

/**
 * A shop grid card (shop-page spec "Product card payload"): the shared card plus the brand, up to
 * two note names per locale, and the selected size. `fromPriceToman` is the price the shopper pays
 * for the lowest enabled size, or for `sizeMl` when a valid `size` was requested (then `sizeMl` is
 * set). `listFromPriceToman` is that size's list price. `promotionPercentage` is the winning
 * Promotion, or null when the list price is what the shopper pays. `rating` is the verified-review
 * summary (unrounded average, null when there is none), as on the perfume detail.
 */
export const shopPerfumeCardSchema = perfumeCardSchema.extend({
  brand: bilingual,
  notes: z.object({
    fa: z.array(z.string()).max(CARD_NOTES_LIMIT),
    en: z.array(z.string()).max(CARD_NOTES_LIMIT),
  }),
  sizeMl: z.number().int().positive().nullable(),
  listFromPriceToman: z.number().int().positive(),
  promotionPercentage: z.number().int().min(1).max(99).nullable(),
  rating: z.object({ average: z.number().nullable(), count: z.number().int().nonnegative() }),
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
  /** The live Promotion the request filtered by, for the "Promotion: <title>" chip; null when there is none. */
  promotion: z.object({ id: z.string(), title: bilingual }).nullable(),
  /**
   * True when the request named a Promotion that is unknown, disabled, scheduled or ended. The filter was
   * ignored and every perfume is listed, so the page drops it from its URL and says why.
   */
  promotionUnavailable: z.boolean(),
});
export type CatalogListPage = z.infer<typeof catalogListPageSchema>;
