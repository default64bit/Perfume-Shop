import { revealRefundDestination } from "../../../../../../../services/admin-refunds.service";
import { auditContext, uuidParam } from "../../../../../../../utils/admin-handlers";
import { useRefundDestinationKeys } from "../../../../../../../utils/refund-keys";
import { requirePermission } from "../../../../../../../utils/require-auth";

// The audited reveal of the shopper's card or IBAN. Every successful call writes `refund_destination.reveal`
// (never the value); the answer is `private, no-store` like every private API response and must not be cached.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "view-refund-destinations");
  return revealRefundDestination({ db: useDb(), keys: useRefundDestinationKeys() }, actor, auditContext(event, actor), uuidParam(event));
});
