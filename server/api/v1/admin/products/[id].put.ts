import { productSaveSchema } from "../../../../../shared/schemas/admin-products";
import { updateProduct } from "../../../../services/admin-products.service";
import { auditContext, imageOwnerDeps, uuidParam } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requireAnyPermission } from "../../../../utils/require-auth";

// Full-document save. Any of the three keys lets an admin in; the service then requires, for each
// section that actually changed, the permission of that section (`403 forbidden_section`).
export default defineEventHandler(async (event) => {
  const actor = await requireAnyPermission(event, ["edit-products", "manage-product-prices", "manage-product-images"]);
  const id = uuidParam(event);
  const input = await parseBody(event, productSaveSchema);
  return updateProduct(imageOwnerDeps(), actor, auditContext(event, actor), id, input);
});
