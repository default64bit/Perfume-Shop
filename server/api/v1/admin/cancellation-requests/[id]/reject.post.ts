import { rejectBodySchema } from "../../../../../../shared/schemas/cancellation-requests";
import { rejectCancellationRequest } from "../../../../../services/admin-cancellation-requests.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// Reject with a 5 to 300 character reason the shopper reads verbatim; the SMS never carries it.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "review-cancellation-requests");
  const id = uuidParam(event);
  const body = await parseBody(event, rejectBodySchema);
  return rejectCancellationRequest({ db: useDb() }, actor, auditContext(event, actor), id, body);
});
