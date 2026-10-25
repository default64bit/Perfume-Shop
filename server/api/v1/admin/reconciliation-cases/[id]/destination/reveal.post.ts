import { revealCaseDestination } from "../../../../../../services/admin-reconciliation.service";
import { auditContext, uuidParam } from "../../../../../../utils/admin-handlers";
import { useRefundDestinationKeys } from "../../../../../../utils/refund-keys";
import { requirePermission } from "../../../../../../utils/require-auth";

// The audited reveal of the shopper's return destination. Every successful call writes `refund_destination.reveal` (never the value);
// the answer is `private, no-store` like every private API response and must not be cached.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "view-refund-destinations");
  return revealCaseDestination({ db: useDb(), keys: useRefundDestinationKeys() }, actor, auditContext(event, actor), uuidParam(event));
});
