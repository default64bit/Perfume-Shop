import { orderTransitionBodySchema } from "../../../../../../shared/schemas/admin-order-detail";
import { transitionAdminOrder } from "../../../../../services/admin-order-detail.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// Start processing, Mark shipped (optional tracking code) or Mark delivered, with the state the admin saw.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-order-fulfillment");
  const id = uuidParam(event);
  const body = await parseBody(event, orderTransitionBodySchema);
  return transitionAdminOrder({ db: useDb(), mediaBaseUrl: useRuntimeConfig().public.mediaBaseUrl }, actor, auditContext(event, actor), id, body);
});
