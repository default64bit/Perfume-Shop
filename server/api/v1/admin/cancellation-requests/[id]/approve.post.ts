import { approveCancellationRequest } from "../../../../../services/admin-cancellation-requests.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { requirePermission } from "../../../../../utils/require-auth";

// Approve: the order becomes `cancelled` (no refund row; the refund is chosen next). `409 request_already_decided`
// for a second reviewer, `403 own_order` on the reviewer's own order.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "review-cancellation-requests");
  return approveCancellationRequest({ db: useDb() }, actor, auditContext(event, actor), uuidParam(event));
});
