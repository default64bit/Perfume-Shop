import { discountSaveSchema } from "../../../../../shared/schemas/admin-discounts";
import { saveDiscount } from "../../../../services/admin-discounts.service";
import { auditContext, uuidParam } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

// Saves a code with the version it was loaded at (`409 stale_version` otherwise).
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-discounts");
  const id = uuidParam(event);
  const input = await parseBody(event, discountSaveSchema);
  return saveDiscount({ db: useDb() }, auditContext(event, actor), id, input);
});
