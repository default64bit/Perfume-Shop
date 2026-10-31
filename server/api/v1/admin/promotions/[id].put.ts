import { promotionSaveSchema } from "../../../../../shared/schemas/admin-promotions";
import { PRIVATE_CACHE_CONTROL } from "../../../../../shared/utils/route-rules";
import { savePromotion } from "../../../../services/admin-promotions.service";
import { auditContext, imageOwnerDeps, uuidParam } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

// Saves a Promotion with the version it was loaded at (`409 stale_version` otherwise).
export default defineEventHandler(async (event) => {
  setResponseHeader(event, "cache-control", PRIVATE_CACHE_CONTROL);
  const actor = await requirePermission(event, "manage-discounts");
  const id = uuidParam(event);
  const input = await parseBody(event, promotionSaveSchema);
  return savePromotion(imageOwnerDeps(), auditContext(event, actor), id, input);
});
