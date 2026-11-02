import { listAuditActorOptions } from "../../../../services/admin-audit-log.service";
import { requirePermission } from "../../../../utils/require-auth";

// The options of the Actor select: every admin with at least one event, ordered by name.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "view-audit-log");
  return listAuditActorOptions({ db: useDb() });
});
