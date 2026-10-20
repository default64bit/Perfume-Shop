import { disableBottleSize } from "../../../../../services/admin-bottle-sizes.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { requirePermission } from "../../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-bottle-sizes");
  return disableBottleSize({ db: useDb() }, auditContext(event, actor), uuidParam(event));
});
