import { requestReturnDetails } from "../../../../../services/admin-reconciliation.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { requirePermission } from "../../../../../utils/require-auth";

// Ask the shopper for the card or IBAN the shop returns their money to (an order case); sends the refund-details-needed SMS.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "resolve-payment-reconciliation");
  return requestReturnDetails({ db: useDb() }, actor, auditContext(event, actor), uuidParam(event));
});
