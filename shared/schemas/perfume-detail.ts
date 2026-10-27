import { z } from "zod";
import { isValidSlug } from "../utils/slug";

const bilingual = z.object({ fa: z.string(), en: z.string() });
const taxonomyEntry = z.object({ id: z.string(), name: bilingual });

/** The `{slug}` path segment: a malformed value is a validation error, never a lookup. */
export const perfumeSlugParamSchema = z.object({ slug: z.string().refine(isValidSlug, "invalid") });

/**
 * One perfume for the product dialog and the dedicated page (shop-page spec "Perfume detail API"):
 * locale-neutral, both languages in one payload, no user data.
 */
export const perfumeDetailSchema = z.object({
  id: z.string(),
  /** Always the canonical (current) slug, even when the request used a historical one. */
  slug: z.string(),
  name: bilingual,
  description: bilingual,
  brand: bilingual,
  gender: z.enum(["women", "men", "both"]),
  temperature: z.enum(["cold", "warm"]),
  /** By published-perfume count descending, then name, then id. */
  notes: z.array(taxonomyEntry),
  /** By name. */
  occasions: z.array(taxonomyEntry),
  /** The optional label/value rows in their configured order. */
  detailRows: z.array(z.object({ label: bilingual, value: bilingual })),
  /** The primary image first, then the others in saved order. */
  images: z
    .array(
      z.object({
        url: z.string().min(1),
        alt: bilingual,
        width: z.number().int().positive(),
        height: z.number().int().positive(),
      }),
    )
    .max(10),
  /**
   * Enabled sizes only, ascending by ml. `priceToman` is what the shopper pays. `listPriceToman` is
   * the list price of that size. They are equal when no Promotion applies.
   */
  sizes: z.array(z.object({ ml: z.number().int().positive(), priceToman: z.number().int().positive(), listPriceToman: z.number().int().positive() })),
  /** The winning all-products Promotion, or null. */
  promotion: z.object({ id: z.string(), percentage: z.number().int().min(1).max(99) }).nullable(),
  unavailable: z.boolean(),
  /** A summary only: the full-precision verified average, null when no review is verified. */
  rating: z.object({ average: z.number().nullable(), count: z.number().int().nonnegative() }),
});
export type PerfumeDetail = z.infer<typeof perfumeDetailSchema>;
