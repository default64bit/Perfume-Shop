import { catalogMenuQuerySchema } from "../../../../shared/schemas/catalog-menu";
import { getCatalogMenu } from "../../../services/catalog-menu.service";
import { emptyPopularRanking } from "../../../services/popular-ranking";

// Public read: no session, no cookie, no audit. The cache header comes from the route rule for this
// allowlisted path (`public, s-maxage=60, stale-while-revalidate=300`).
export default defineEventHandler(async (event) => {
  const query = catalogMenuQuerySchema.safeParse(getQuery(event));
  if (!query.success) {
    throw createError({ statusCode: 400, statusMessage: "Bad Request", data: { code: "validation_failed" } });
  }
  return getCatalogMenu({
    db: useDb(),
    // Replaced by the Popular scoring service when the catalog effort ships it.
    ranking: emptyPopularRanking,
    mediaBaseUrl: useRuntimeConfig(event).public.mediaBaseUrl,
    locale: query.data.locale,
  });
});
