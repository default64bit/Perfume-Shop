import { promotionCreateSchema } from "../../../../../shared/schemas/admin-promotions";
import { PRIVATE_CACHE_CONTROL } from "../../../../../shared/utils/route-rules";
import { createPromotion } from "../../../../services/admin-promotions.service";
import { auditContext, imageOwnerDeps } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  setResponseHeader(event, "cache-control", PRIVATE_CACHE_CONTROL);
  const actor = await requirePermission(event, "manage-discounts");
  const input = await parseBody(event, promotionCreateSchema);
  const created = await createPromotion(imageOwnerDeps(), auditContext(event, actor), input);
  setResponseStatus(event, 201);
  return created;
});
