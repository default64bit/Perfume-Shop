import { getRouterParam } from "h3";
import { z } from "zod";
import { getAuditEvent } from "../../../../services/admin-audit-log.service";
import { validationFailed } from "../../../../utils/domain-errors";
import { requirePermission } from "../../../../utils/require-auth";

// One event in full, for the Details panel. A malformed id is a 400; an unknown well-formed id is a 404.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "view-audit-log");
  const id = z.string().uuid().safeParse(getRouterParam(event, "id"));
  if (!id.success) throw validationFailed({ id: ["invalid"] });
  return getAuditEvent({ db: useDb() }, id.data);
});
