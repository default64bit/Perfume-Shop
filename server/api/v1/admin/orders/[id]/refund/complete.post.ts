import { recordTransferBodySchema } from "../../../../../../../shared/schemas/admin-refunds";
import { recordRefundTransfer } from "../../../../../../services/admin-refunds.service";
import { auditContext, uuidParam } from "../../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../../utils/parse-body";
import { requirePermission } from "../../../../../../utils/require-auth";

// Records the bank transfer made outside the app: completes the refund and moves the order to `refunded`.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "issue-refunds");
  const id = uuidParam(event);
  const body = await parseBody(event, recordTransferBodySchema);
  return recordRefundTransfer({ db: useDb() }, actor, auditContext(event, actor), id, body);
});
