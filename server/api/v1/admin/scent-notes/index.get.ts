import { adminListQuerySchema } from "../../../../../shared/schemas/admin-list";
import { scentNoteService } from "../../../../services/admin-taxonomy.service";
import { parseQuery } from "../../../../utils/parse-query";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  await requirePermission(event, "manage-scent-notes");
  return scentNoteService.list({ db: useDb() }, parseQuery(event, adminListQuerySchema));
});
