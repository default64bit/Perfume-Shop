import { deliveryCorrectionBodySchema } from "../../../../../../shared/schemas/admin-order-detail";
import { correctOrderDelivery } from "../../../../../services/admin-order-detail.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// One pre-shipment correction of the delivery destination and recipient contact; sends no SMS.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-order-fulfillment");
  const id = uuidParam(event);
  const body = await parseBody(event, deliveryCorrectionBodySchema);
  return correctOrderDelivery({ db: useDb(), mediaBaseUrl: useRuntimeConfig().public.mediaBaseUrl }, actor, auditContext(event, actor), id, body);
});
