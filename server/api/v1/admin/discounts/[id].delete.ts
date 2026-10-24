import { discountDeleteQuerySchema } from "../../../../../shared/schemas/admin-discounts";
import { deleteDiscount } from "../../../../services/admin-discounts.service";
import { auditContext, uuidParam } from "../../../../utils/admin-handlers";
import { parseQuery } from "../../../../utils/parse-query";
import { requirePermission } from "../../../../utils/require-auth";

// Deletes a never-used code; the version it was loaded at is the `expectedUpdatedAt` query parameter.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-discounts");
  const id = uuidParam(event);
  const { expectedUpdatedAt } = parseQuery(event, discountDeleteQuerySchema);
  await deleteDiscount({ db: useDb() }, auditContext(event, actor), id, expectedUpdatedAt);
  setResponseStatus(event, 204);
  return null;
});
