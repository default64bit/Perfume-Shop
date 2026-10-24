import { reviewReasonBodySchema } from "../../../../../../shared/schemas/admin-reviews";
import { moderateReview } from "../../../../../services/admin-reviews.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// pending to rejected. The body carries the internal reason (3 to 500 characters).
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "moderate-reviews");
  const id = uuidParam(event);
  const { reason } = await parseBody(event, reviewReasonBodySchema);
  return moderateReview({ db: useDb() }, actor, auditContext(event, actor), id, "reject", reason);
});
