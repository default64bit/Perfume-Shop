import { moderateReview } from "../../../../../services/admin-reviews.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { requirePermission } from "../../../../../utils/require-auth";

// pending to verified. No body and no reason.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "moderate-reviews");
  return moderateReview({ db: useDb() }, actor, auditContext(event, actor), uuidParam(event), "verify");
});
