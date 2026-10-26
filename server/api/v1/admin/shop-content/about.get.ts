import { getAbout } from "../../../../services/admin-shop-content.service";
import { imageOwnerDeps } from "../../../../utils/admin-handlers";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  await requirePermission(event, "manage-shop-content");
  return getAbout(imageOwnerDeps());
});
