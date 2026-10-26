import { bulkNoFundsBodySchema } from "../../../../../shared/schemas/admin-reconciliation";
import { bulkNoFunds } from "../../../../services/admin-reconciliation.service";
import { auditContext } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

// Up to 20 likely-returned-automatically cases marked "no money received" at once: all or nothing, one audit event per case.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "resolve-payment-reconciliation");
  const body = await parseBody(event, bulkNoFundsBodySchema);
  return bulkNoFunds({ db: useDb() }, actor, auditContext(event, actor), body);
});
