import { buildPopularItems } from "../../../services/landing-popular.service";
import { createPopularHandler } from "../../../services/popular.handler";
import { emptyPopularRanking } from "../../../services/popular-ranking";

export default createPopularHandler((event, filter) =>
  buildPopularItems({
    db: useDb(),
    // Replaced by the Popular scoring service when the catalog effort ships it.
    ranking: emptyPopularRanking,
    filter,
    mediaBaseUrl: useRuntimeConfig(event).public.mediaBaseUrl,
  }),
);
