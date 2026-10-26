import { perfumeSlugParamSchema } from "../../../../../../shared/schemas/perfume-detail";
import { getPerfumeReviews, invalidReviewCursor } from "../../../../../services/catalog-reviews.service";
import { perfumeNotFound } from "../../../../../services/catalog-detail.service";

// Public read: no session, no cookie, no audit, no user data. The cache header comes from the pattern
// rule for `/api/v1/catalog/perfumes/*/reviews` (`public, s-maxage=60, stale-while-revalidate=300`);
// an error response is `private, no-store`.
export default defineEventHandler(async (event) => {
  const params = perfumeSlugParamSchema.safeParse(getRouterParams(event));
  if (!params.success) throw perfumeNotFound();
  const cursor = getQuery(event).cursor;
  if (cursor !== undefined && typeof cursor !== "string") throw invalidReviewCursor();
  return getPerfumeReviews({ db: useDb(), slug: params.data.slug, cursor: cursor || null });
});
