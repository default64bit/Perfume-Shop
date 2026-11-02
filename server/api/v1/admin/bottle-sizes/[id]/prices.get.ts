import { bottleSizePricesQuerySchema } from "../../../../../../shared/schemas/admin-bottle-sizes";
import { getBottleSizePricePanel } from "../../../../../services/admin-bottle-sizes.service";
import { uuidParam } from "../../../../../utils/admin-handlers";
import { parseQuery } from "../../../../../utils/parse-query";
import { requirePermission } from "../../../../../utils/require-auth";

// The price panel of a disabled size. Seeing perfume names and prices needs the price permission as well.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "manage-bottle-sizes");
  await requirePermission(event, "manage-product-prices");
  return getBottleSizePricePanel({ db: useDb() }, uuidParam(event), parseQuery(event, bottleSizePricesQuerySchema));
});
