import { getReconciliationCase } from "../../../../services/admin-reconciliation.service";
import { uuidParam } from "../../../../utils/admin-handlers";
import { requirePermission } from "../../../../utils/require-auth";

// One case with the attempt's facts and the actions this admin may take. Read-only; an unknown id is `404`.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "view-payment-reconciliation");
  return getReconciliationCase({ db: useDb() }, actor, uuidParam(event));
});
