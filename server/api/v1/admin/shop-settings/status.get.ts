import { getCheckoutStatus } from "../../../../services/admin-shop-settings.service";
import { requireAnyPermission } from "../../../../utils/require-auth";

// Only whether checkout can open, so the Orders page can show its alert to an admin who may not read the settings.
export default defineEventHandler(async (event) => {
  await requireAnyPermission(event, ["view-orders", "view-shop-settings"]);
  return getCheckoutStatus({ db: useDb() });
});
