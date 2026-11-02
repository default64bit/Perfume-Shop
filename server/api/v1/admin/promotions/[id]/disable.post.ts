import { promotionStateBodySchema } from "../../../../../../shared/schemas/admin-promotions";
import { PRIVATE_CACHE_CONTROL } from "../../../../../../shared/utils/route-rules";
import { disablePromotion } from "../../../../../services/admin-promotions.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// Disable a Promotion; the version it was loaded at is required (`409 stale_version` otherwise).
export default defineEventHandler(async (event) => {
  setResponseHeader(event, "cache-control", PRIVATE_CACHE_CONTROL);
  const actor = await requirePermission(event, "manage-discounts");
  const id = uuidParam(event);
  const { expectedUpdatedAt } = await parseBody(event, promotionStateBodySchema);
  return disablePromotion({ db: useDb() }, auditContext(event, actor), id, expectedUpdatedAt);
});
