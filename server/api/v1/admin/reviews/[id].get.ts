import { getAdminReview } from "../../../../services/admin-reviews.service";
import { uuidParam } from "../../../../utils/admin-handlers";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "moderate-reviews");
  return getAdminReview({ db: useDb() }, actor.userId, uuidParam(event));
});
