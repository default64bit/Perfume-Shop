import { resolveBodySchema } from "../../../../../../shared/schemas/admin-reconciliation";
import { resolveReconciliationCase } from "../../../../../services/admin-reconciliation.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// Credit a late top-up, return money the gateway kept for an ended order, or record that no money arrived. Evidence and reason on every one.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "resolve-payment-reconciliation");
  const id = uuidParam(event);
  const body = await parseBody(event, resolveBodySchema);
  return resolveReconciliationCase({ db: useDb() }, actor, auditContext(event, actor), id, body);
});
