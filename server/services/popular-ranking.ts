import type { PopularFilter } from "../../shared/schemas/popular";

/**
 * The only source of Popular order (catalog-browsing spec). Returns distinct ids of published
 * perfumes, best first, at most `limit` of them; `[]` is a normal result. The optional filter
 * restricts eligible perfumes before ranking (gender women/men include the product gender `both`;
 * temperature is exact) with the same score and tie-breaks; zero-score perfumes stay ineligible
 * and the result is never padded.
 */
export interface PopularRanking {
  top(limit: number, filter?: PopularFilter): Promise<string[]>;
}

/** Conformant stand-in until the catalog effort implements scoring. */
export const emptyPopularRanking: PopularRanking = { top: async () => [] };
