import { refundBodySchema } from "../../../../../../shared/schemas/admin-refunds";
import { refundOrder } from "../../../../../services/admin-refunds.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// Refund a cancelled, paid order in full: to the wallet at once, or by bank transfer (the shopper is asked for
// details). A repeat of the choice answers `200` with the same result; `403 own_order` on the admin's own order.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "issue-refunds");
  const id = uuidParam(event);
  const body = await parseBody(event, refundBodySchema);
  return refundOrder({ db: useDb() }, actor, auditContext(event, actor), id, body);
});
