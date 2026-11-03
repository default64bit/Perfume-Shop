import { promotionListQuerySchema } from "../../../../../shared/schemas/admin-promotions";
import { PRIVATE_CACHE_CONTROL } from "../../../../../shared/utils/route-rules";
import { listAdminPromotions } from "../../../../services/admin-promotions.service";
import { imageOwnerDeps } from "../../../../utils/admin-handlers";
import { parseQuery } from "../../../../utils/parse-query";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  setResponseHeader(event, "cache-control", PRIVATE_CACHE_CONTROL);
  await requirePermission(event, "manage-discounts");
  return listAdminPromotions(imageOwnerDeps(), parseQuery(event, promotionListQuerySchema));
});
