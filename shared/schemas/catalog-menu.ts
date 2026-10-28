import { z } from "zod";

const bilingual = z.object({ fa: z.string(), en: z.string() });

const menuImage = z.object({
  url: z.string().min(1),
  alt: bilingual,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

// `image` is omitted, never null, when an entry has none.
const menuEntry = z.object({
  id: z.string(),
  name: bilingual,
  image: menuImage.optional(),
});

export const MENU_LIMITS = { brands: 8, notes: 10, popular: 6 } as const;

export const catalogMenuSchema = z.object({
  brands: z.array(menuEntry).max(MENU_LIMITS.brands),
  notes: z.array(menuEntry).max(MENU_LIMITS.notes),
  popular: z
    .array(
      z.object({
        slug: z.string(),
        name: bilingual,
        image: menuImage,
        /** The price the shopper pays for the lowest enabled size, in integer Toman. */
        fromPriceToman: z.number().int().positive(),
        listFromPriceToman: z.number().int().positive().optional(),
        promotionPercentage: z.number().int().min(1).max(99).nullable().optional(),
        unavailable: z.boolean(),
      }),
    )
    .max(MENU_LIMITS.popular),
});

export const catalogMenuQuerySchema = z.object({ locale: z.enum(["fa", "en"]).default("fa") });

export type CatalogMenu = z.infer<typeof catalogMenuSchema>;
export type MenuImage = z.infer<typeof menuImage>;
export type MenuEntry = z.infer<typeof menuEntry>;
export { menuEntry as menuEntrySchema };
