import { switchRefundToWallet } from "../../../../../../services/admin-refunds.service";
import { auditContext, uuidParam } from "../../../../../../utils/admin-handlers";
import { requirePermission } from "../../../../../../utils/require-auth";

// A bank refund the shopper has not supplied details for becomes a wallet refund on the same row.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "issue-refunds");
  return switchRefundToWallet({ db: useDb() }, actor, auditContext(event, actor), uuidParam(event));
});
