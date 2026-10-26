import { adminListQuerySchema } from "../../../../../shared/schemas/admin-list";
import { scentNoteService } from "../../../../services/admin-taxonomy.service";
import { taxonomyDeps } from "../../../../utils/admin-handlers";
import { parseQuery } from "../../../../utils/parse-query";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  await requirePermission(event, "manage-scent-notes");
  return scentNoteService.list(taxonomyDeps(), parseQuery(event, adminListQuerySchema));
});
