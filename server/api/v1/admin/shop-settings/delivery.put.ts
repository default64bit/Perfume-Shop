import { deliverySaveSchema } from "../../../../../shared/schemas/admin-shop-settings";
import { saveDelivery } from "../../../../services/admin-shop-settings.service";
import { auditContext } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

// Delivery fee and free-delivery threshold, saved together (`409 stale_settings` when the row moved on).
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-delivery-settings");
  const input = await parseBody(event, deliverySaveSchema);
  return saveDelivery({ db: useDb() }, auditContext(event, actor), input);
});
