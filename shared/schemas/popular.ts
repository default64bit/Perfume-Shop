import { z } from "zod";
import { perfumeCardSchema } from "./perfume-card";

/** Perfumes shown per landing Popular tab: rank 1 is the large card, then six small ones. */
export const POPULAR_LIMIT = 7;

export const POPULAR_TABS = ["women", "men", "cold", "warm"] as const;
export type PopularTab = (typeof POPULAR_TABS)[number];

export type PopularFilter = { gender: "women" | "men"; temperature?: never } | { temperature: "cold" | "warm"; gender?: never };

/** Exactly one filter, no other parameter: the public Popular endpoint's query. */
export const popularQuerySchema = z.union([
  z.object({ gender: z.enum(["women", "men"]) }).strict(),
  z.object({ temperature: z.enum(["cold", "warm"]) }).strict(),
]);

export const popularItemsSchema = z.object({ items: z.array(perfumeCardSchema).max(POPULAR_LIMIT) });
export type PopularItems = z.infer<typeof popularItemsSchema>;

export function tabFilter(tab: PopularTab): PopularFilter {
  switch (tab) {
    case "women":
      return { gender: "women" };
    case "men":
      return { gender: "men" };
    case "cold":
      return { temperature: "cold" };
    case "warm":
      return { temperature: "warm" };
  }
}

/** Women lists women or both, Men lists men or both (the product gender `both`); temperature is exact. */
export function perfumeMatchesPopularFilter(
  perfume: { gender: "women" | "men" | "both"; temperature: "cold" | "warm" },
  filter: PopularFilter,
): boolean {
  if (filter.gender) return perfume.gender === filter.gender || perfume.gender === "both";
  return perfume.temperature === filter.temperature;
}
