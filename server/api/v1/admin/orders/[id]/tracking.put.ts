import { orderTrackingBodySchema } from "../../../../../../shared/schemas/admin-order-detail";
import { updateOrderTracking } from "../../../../../services/admin-order-detail.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// Edits or removes the tracking code of a shipped or delivered order; sends no SMS.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-order-fulfillment");
  const id = uuidParam(event);
  const body = await parseBody(event, orderTrackingBodySchema);
  return updateOrderTracking({ db: useDb(), mediaBaseUrl: useRuntimeConfig().public.mediaBaseUrl }, actor, auditContext(event, actor), id, body);
});
