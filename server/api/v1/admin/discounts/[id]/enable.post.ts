import { discountStateBodySchema } from "../../../../../../shared/schemas/admin-discounts";
import { enableDiscount } from "../../../../../services/admin-discounts.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// enable a code; the version it was loaded at is required (`409 stale_version` otherwise).
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-discounts");
  const id = uuidParam(event);
  const { expectedUpdatedAt } = await parseBody(event, discountStateBodySchema);
  return enableDiscount({ db: useDb() }, auditContext(event, actor), id, expectedUpdatedAt);
});
