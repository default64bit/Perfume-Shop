import { productStateBodySchema } from "../../../../../../shared/schemas/admin-products";
import { archiveProduct } from "../../../../../services/admin-products.service";
import { auditContext, imageOwnerDeps, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// draft or published to archived. Needs the document version (`409 stale_version` otherwise).
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "archive-products");
  const id = uuidParam(event);
  const input = await parseBody(event, productStateBodySchema);
  return archiveProduct(imageOwnerDeps(), actor, auditContext(event, actor), id, input);
});
