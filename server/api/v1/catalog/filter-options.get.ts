import { filterOptionsQuerySchema } from "../../../../shared/schemas/filter-options";
import { getFilterOptions } from "../../../services/filter-options.service";

// Public read: no session, no cookie, no audit. The cache header comes from the route rule for this
// allowlisted path (`public, s-maxage=60, stale-while-revalidate=300`); the body carries no user data.
export default defineEventHandler(async (event) => {
  const query = filterOptionsQuerySchema.safeParse(getQuery(event));
  if (!query.success) {
    throw createError({ statusCode: 400, statusMessage: "Bad Request", data: { code: "validation_failed" } });
  }
  return getFilterOptions({
    db: useDb(),
    mediaBaseUrl: useRuntimeConfig(event).public.mediaBaseUrl,
    locale: query.data.locale,
  });
});
