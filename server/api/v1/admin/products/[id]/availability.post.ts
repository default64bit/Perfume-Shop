import { productAvailabilityBodySchema } from "../../../../../../shared/schemas/admin-products";
import { setProductAvailability } from "../../../../../services/admin-products.service";
import { auditContext, imageOwnerDeps, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// Sets `available` on a published perfume (`409 invalid_transition` otherwise). Needs the document version.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-product-availability");
  const id = uuidParam(event);
  const input = await parseBody(event, productAvailabilityBodySchema);
  return setProductAvailability(imageOwnerDeps(), actor, auditContext(event, actor), id, input);
});
