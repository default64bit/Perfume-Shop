import { adminOrderBoardQuerySchema } from "../../../../../shared/schemas/admin-orders-board";
import { listAdminOrderBoardColumn } from "../../../../services/admin-orders.service";
import { parseQuery } from "../../../../utils/parse-query";
import { requirePermission } from "../../../../utils/require-auth";

// One Board column (admin-orders spec "Board view"): the cards of one state, 20 from `offset`.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "view-orders");
  return listAdminOrderBoardColumn({ db: useDb(), mediaBaseUrl: useRuntimeConfig().public.mediaBaseUrl }, parseQuery(event, adminOrderBoardQuerySchema));
});
