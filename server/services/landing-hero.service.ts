import type { Db } from "../database/types";
import { HERO_LIMIT, type LandingSectionData } from "../../shared/schemas/landing";
import * as repository from "../repositories/catalog-menu.repository";
import { perfumeCards } from "./perfume-cards";
import type { PopularRanking } from "./popular-ranking";

export interface HeroDeps {
  db: Db;
  ranking: PopularRanking;
  mediaBaseUrl: string;
}

// How many newest candidates to hydrate per fill round; a few perfumes may be incomplete.
const FILL_BATCH = HERO_LIMIT * 2;
const FILL_ROUNDS = 3;

/**
 * Hero carousel perfumes (landing spec): `PopularRanking.top(10)` in rank order, then filled with
 * the newest published perfumes not already listed. The fill is a hero-only exception; Popular
 * sections never pad. Drafts and archived perfumes cannot appear.
 */
export async function buildHeroSection({ db, ranking, mediaBaseUrl }: HeroDeps): Promise<LandingSectionData["hero"]> {
  const rankedIds = await ranking.top(HERO_LIMIT);
  const slides = await perfumeCards(db, rankedIds, mediaBaseUrl);

  const seen = new Set(rankedIds);
  for (let round = 0; round < FILL_ROUNDS && slides.length < HERO_LIMIT; round++) {
    const candidates = await repository.newestPublishedPerfumeIds(db, FILL_BATCH, [...seen]);
    if (candidates.length === 0) break;
    candidates.forEach((id) => seen.add(id));
    for (const card of await perfumeCards(db, candidates, mediaBaseUrl)) {
      if (slides.length < HERO_LIMIT) slides.push(card);
    }
    if (candidates.length < FILL_BATCH) break;
  }
  return { slides };
}
