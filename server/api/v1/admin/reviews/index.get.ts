import { adminReviewListQuerySchema } from "../../../../../shared/schemas/admin-reviews";
import { listAdminReviews } from "../../../../services/admin-reviews.service";
import { parseQuery } from "../../../../utils/parse-query";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "moderate-reviews");
  return listAdminReviews({ db: useDb() }, actor.userId, parseQuery(event, adminReviewListQuerySchema));
});
