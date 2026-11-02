import { z } from "zod";
import { menuEntrySchema } from "./catalog-menu";

const bilingual = z.object({ fa: z.string(), en: z.string() });

/** An occasion filter option: no image in v1. */
export const filterOccasionSchema = z.object({ id: z.string(), name: bilingual });

/**
 * The shop filter panel's options (shop-page spec "Filter options endpoint"): every brand, note and
 * occasion referenced by at least one published perfume (uncapped, no per-option counts) and the
 * price bounds over published perfumes' lowest enabled-size prices, both null when nothing is
 * published. Brands and notes reuse the menu entry shape (`image` is omitted, never null).
 */
export const filterOptionsSchema = z.object({
  brands: z.array(menuEntrySchema),
  notes: z.array(menuEntrySchema),
  occasions: z.array(filterOccasionSchema),
  priceBounds: z.object({
    /** Integer Toman, never parsed from a localized string. */
    min: z.number().int().positive().nullable(),
    max: z.number().int().positive().nullable(),
  }),
});

/** Names are ordered in this locale; the response carries both locales either way. */
export const filterOptionsQuerySchema = z.object({ locale: z.enum(["fa", "en"]).default("fa") });

export type FilterOptions = z.infer<typeof filterOptionsSchema>;
