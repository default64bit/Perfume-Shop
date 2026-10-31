import { PRIVATE_CACHE_CONTROL } from "../../../../../shared/utils/route-rules";
import { getPromotionDetail } from "../../../../services/admin-promotions.service";
import { imageOwnerDeps, uuidParam } from "../../../../utils/admin-handlers";
import { requirePermission } from "../../../../utils/require-auth";

// One Promotion with everything the edit dialog needs, read fresh so its update timestamp is current.
export default defineEventHandler(async (event) => {
  setResponseHeader(event, "cache-control", PRIVATE_CACHE_CONTROL);
  await requirePermission(event, "manage-discounts");
  return getPromotionDetail(imageOwnerDeps(), uuidParam(event));
});
