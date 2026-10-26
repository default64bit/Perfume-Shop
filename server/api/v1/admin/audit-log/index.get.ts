import { adminAuditListQuerySchema } from "../../../../../shared/schemas/admin-audit-log";
import { listAuditLog } from "../../../../services/admin-audit-log.service";
import { parseQuery } from "../../../../utils/parse-query";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  await requirePermission(event, "view-audit-log");
  const query = parseQuery(event, adminAuditListQuerySchema);
  return listAuditLog({ db: useDb() }, query.cursor);
});
