import { normalizeSearchText } from "./search-normalize";

/** The gender and temperature values of the categories a search text matched. */
export interface CategoryMatch {
  genders: ("women" | "men" | "both")[];
  temperatures: ("cold" | "warm")[];
}

// Category names (catalog search matches them like labels). A query matches a category when it is a
// prefix of one of its Persian or English names, so "men" never matches "women". Women lists
// perfumes whose gender is women or both, Men lists men or both (catalog-browsing "Catalog categories").
const CATEGORY_NAMES = [
  { names: ["women", "زنانه"], genders: ["women", "both"] as const, temperatures: [] as const },
  { names: ["men", "مردانه"], genders: ["men", "both"] as const, temperatures: [] as const },
  { names: ["cold", "سرد"], genders: [] as const, temperatures: ["cold"] as const },
  { names: ["warm", "گرم"], genders: [] as const, temperatures: ["warm"] as const },
];

/**
 * The one definition of category-name matching, shared by the landing suggestions and the shop
 * results (shop-page spec "Results search matching"). `normalizedQuery` is already normalized with
 * `normalizeSearchText`; an empty query matches no category.
 */
export function categoryMatchFor(normalizedQuery: string): CategoryMatch {
  const genders = new Set<"women" | "men" | "both">();
  const temperatures = new Set<"cold" | "warm">();
  if (!normalizedQuery) return { genders: [], temperatures: [] };
  for (const category of CATEGORY_NAMES) {
    if (!category.names.some((name) => normalizeSearchText(name).startsWith(normalizedQuery))) continue;
    category.genders.forEach((gender) => genders.add(gender));
    category.temperatures.forEach((temperature) => temperatures.add(temperature));
  }
  return { genders: [...genders], temperatures: [...temperatures] };
}
