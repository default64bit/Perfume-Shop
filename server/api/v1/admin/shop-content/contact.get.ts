import { getContact } from "../../../../services/admin-shop-content.service";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  await requirePermission(event, "manage-shop-content");
  return getContact({ db: useDb() });
});
