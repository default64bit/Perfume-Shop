import { trackingSaveSchema } from "../../../../../shared/schemas/admin-shop-settings";
import { saveTracking } from "../../../../services/admin-shop-settings.service";
import { auditContext } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

// The Iran Post tracking URL prefix; null clears it (`409 stale_settings` when the row moved on).
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-delivery-settings");
  const input = await parseBody(event, trackingSaveSchema);
  return saveTracking({ db: useDb() }, auditContext(event, actor), input);
});
