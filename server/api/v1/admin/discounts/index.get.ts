import { discountListQuerySchema } from "../../../../../shared/schemas/admin-discounts";
import { listAdminDiscounts } from "../../../../services/admin-discounts.service";
import { parseQuery } from "../../../../utils/parse-query";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  await requirePermission(event, "manage-discounts");
  return listAdminDiscounts({ db: useDb() }, parseQuery(event, discountListQuerySchema));
});
