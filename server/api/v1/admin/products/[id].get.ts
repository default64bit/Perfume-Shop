import { getProductDocument } from "../../../../services/admin-products.service";
import { imageOwnerDeps, uuidParam } from "../../../../utils/admin-handlers";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "view-products");
  return getProductDocument(imageOwnerDeps(), actor, uuidParam(event));
});
