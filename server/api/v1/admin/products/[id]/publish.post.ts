import { productStateBodySchema } from "../../../../../../shared/schemas/admin-products";
import { publishProduct } from "../../../../../services/admin-products.service";
import { auditContext, imageOwnerDeps, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// draft to published, running the full publication rules. Needs the document version (`409 stale_version` otherwise).
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "publish-products");
  const id = uuidParam(event);
  const input = await parseBody(event, productStateBodySchema);
  return publishProduct(imageOwnerDeps(), actor, auditContext(event, actor), id, input);
});
