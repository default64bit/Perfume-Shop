import { z } from "zod";

const bilingual = z.object({ fa: z.string(), en: z.string() });

/** A perfume as shown on a storefront card: complete or not shown at all. */
export const perfumeCardSchema = z.object({
  /** Stable identifier (slugs can be renamed); favorites and other actions address the perfume by it. */
  id: z.string(),
  slug: z.string(),
  name: bilingual,
  image: z.object({
    url: z.string().min(1),
    alt: bilingual,
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  }),
  /** The price the shopper pays for the lowest enabled size, in integer Toman. */
  fromPriceToman: z.number().int().positive(),
  /** The list price of the size that produced `fromPriceToman`. */
  listFromPriceToman: z.number().int().positive().optional(),
  /** The winning Promotion's percentage, or null when the list price is what the shopper pays. */
  promotionPercentage: z.number().int().min(1).max(99).nullable().optional(),
  unavailable: z.boolean(),
});

export type PerfumeCard = z.infer<typeof perfumeCardSchema>;
