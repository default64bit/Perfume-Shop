import { scentNoteInputSchema } from "../../../../../shared/schemas/admin-taxonomy";
import { scentNoteService } from "../../../../services/admin-taxonomy.service";
import { auditContext, taxonomyDeps, uuidParam } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-scent-notes");
  const id = uuidParam(event);
  const input = await parseBody(event, scentNoteInputSchema);
  return scentNoteService.update(taxonomyDeps(), auditContext(event, actor), id, input);
});
