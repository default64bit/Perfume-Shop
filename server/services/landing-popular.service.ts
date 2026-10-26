import type { Db } from "../database/types";
import { POPULAR_LIMIT, perfumeMatchesPopularFilter, type PopularFilter, type PopularItems } from "../../shared/schemas/popular";
import * as repository from "../repositories/catalog-menu.repository";
import { perfumeCards } from "./perfume-cards";
import type { PopularRanking } from "./popular-ranking";

export interface PopularDeps {
  db: Db;
  ranking: PopularRanking;
  filter: PopularFilter;
  mediaBaseUrl: string;
}

/**
 * One landing Popular tab: `PopularRanking.top(7, filter)` hydrated into cards. The ranking is the
 * only source of order and eligibility, so nothing is padded; the service only re-checks what a
 * caller must (still published, complete card, and the tab's own gender/temperature rule) and drops
 * anything else without back-filling.
 */
export async function buildPopularItems({ db, ranking, filter, mediaBaseUrl }: PopularDeps): Promise<PopularItems> {
  const rankedIds = await ranking.top(POPULAR_LIMIT, filter);
  const facets = await repository.perfumeFacets(db, rankedIds);
  const eligibleIds = rankedIds.filter((id) => {
    const facet = facets.get(id);
    return facet !== undefined && perfumeMatchesPopularFilter(facet, filter);
  });
  const items = await perfumeCards(db, eligibleIds, mediaBaseUrl);
  return { items: items.slice(0, POPULAR_LIMIT) };
}
