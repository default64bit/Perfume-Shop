import { z } from "zod";
import { menuEntrySchema } from "./catalog-menu";
import { perfumeCardSchema } from "./perfume-card";

export const SUGGESTION_LIMITS = { perfumes: 5, entries: 3, minQueryLength: 2, maxQueryLength: 100 } as const;

const bilingual = z.object({ fa: z.string(), en: z.string() });

/** A perfume card plus the localized brand shown beside the name. */
export const suggestionPerfumeSchema = perfumeCardSchema.extend({ brand: bilingual.optional() });

export const searchSuggestionsQuerySchema = z.object({ q: z.string().max(SUGGESTION_LIMITS.maxQueryLength) });

export const searchSuggestionsSchema = z.object({
  perfumes: z.array(suggestionPerfumeSchema).max(SUGGESTION_LIMITS.perfumes),
  /** Brands and notes together never exceed three entries. */
  brands: z.array(menuEntrySchema).max(SUGGESTION_LIMITS.entries),
  notes: z.array(menuEntrySchema).max(SUGGESTION_LIMITS.entries),
});
export type SearchSuggestions = z.infer<typeof searchSuggestionsSchema>;
