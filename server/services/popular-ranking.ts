/**
 * The only source of Popular order (catalog-browsing spec). Returns distinct ids of published
 * perfumes, best first, at most `limit` of them. `[]` is a normal result.
 */
export interface PopularRanking {
  top(limit: number): Promise<string[]>;
}

/** Conformant stand-in until the catalog effort implements scoring. */
export const emptyPopularRanking: PopularRanking = { top: async () => [] };
