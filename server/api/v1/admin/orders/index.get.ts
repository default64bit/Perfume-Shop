import { adminOrderListQuerySchema } from "../../../../../shared/schemas/admin-orders";
import { listAdminOrders } from "../../../../services/admin-orders.service";
import { parseQuery } from "../../../../utils/parse-query";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  await requirePermission(event, "view-orders");
  return listAdminOrders({ db: useDb() }, parseQuery(event, adminOrderListQuerySchema));
});
