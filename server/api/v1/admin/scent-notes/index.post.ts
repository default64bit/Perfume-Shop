import { scentNoteInputSchema } from "../../../../../shared/schemas/admin-taxonomy";
import { scentNoteService } from "../../../../services/admin-taxonomy.service";
import { auditContext, taxonomyDeps } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-scent-notes");
  const input = await parseBody(event, scentNoteInputSchema);
  const record = await scentNoteService.create(taxonomyDeps(), auditContext(event, actor), input);
  setResponseStatus(event, 201);
  return record;
});
