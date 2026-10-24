import { getShopSettings } from "../../../../services/admin-shop-settings.service";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  await requirePermission(event, "view-shop-settings");
  return getShopSettings({ db: useDb() });
});
