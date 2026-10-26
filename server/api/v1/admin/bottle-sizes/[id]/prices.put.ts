import { bottleSizePricesBodySchema } from "../../../../../../shared/schemas/admin-bottle-sizes";
import { saveBottleSizePrices } from "../../../../../services/admin-bottle-sizes.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// Bulk prices for a disabled size. A price write is governed by `manage-product-prices` exactly as in a product save.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "manage-bottle-sizes");
  const actor = await requirePermission(event, "manage-product-prices");
  const id = uuidParam(event);
  const input = await parseBody(event, bottleSizePricesBodySchema);
  return saveBottleSizePrices({ db: useDb() }, auditContext(event, actor), id, input);
});
