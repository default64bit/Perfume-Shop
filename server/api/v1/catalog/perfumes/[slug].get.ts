import { perfumeSlugParamSchema } from "../../../../../shared/schemas/perfume-detail";
import { getPerfumeDetail, perfumeNotFound } from "../../../../services/catalog-detail.service";

// Public read: no session, no cookie, no audit. The cache header comes from the pattern rule for
// `/api/v1/catalog/perfumes/*` (`public, s-maxage=60, stale-while-revalidate=300`); an error response
// is `private, no-store`. A malformed slug answers the same 404 as an unknown one.
export default defineEventHandler(async (event) => {
  const params = perfumeSlugParamSchema.safeParse(getRouterParams(event));
  if (!params.success) throw perfumeNotFound();
  return getPerfumeDetail({
    db: useDb(),
    mediaBaseUrl: useRuntimeConfig(event).public.mediaBaseUrl,
    slug: params.data.slug,
  });
});
