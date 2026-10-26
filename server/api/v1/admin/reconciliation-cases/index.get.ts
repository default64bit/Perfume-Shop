import { reconciliationListQuerySchema } from "../../../../../shared/schemas/admin-reconciliation";
import { listReconciliationCases } from "../../../../services/admin-reconciliation.service";
import { parseQuery } from "../../../../utils/parse-query";
import { requirePermission } from "../../../../utils/require-auth";

// The Payment reconciliation queue: Open (needs review first) or Resolved, filtered and searched, 20 rows a page. Read-only; never calls the provider.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "view-payment-reconciliation");
  return listReconciliationCases({ db: useDb() }, parseQuery(event, reconciliationListQuerySchema));
});
