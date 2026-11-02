import { PRIVATE_CACHE_CONTROL } from "../../../../../shared/utils/route-rules";
import { deletePromotion } from "../../../../services/admin-promotions.service";
import { auditContext, uuidParam } from "../../../../utils/admin-handlers";
import { requirePermission } from "../../../../utils/require-auth";

// Deletes a Promotion no order line references (`409 in_use` otherwise).
export default defineEventHandler(async (event) => {
  setResponseHeader(event, "cache-control", PRIVATE_CACHE_CONTROL);
  const actor = await requirePermission(event, "manage-discounts");
  await deletePromotion({ db: useDb() }, auditContext(event, actor), uuidParam(event));
  setResponseStatus(event, 204);
  return null;
});
