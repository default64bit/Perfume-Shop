import { taxonomyInputSchema } from "../../../../../shared/schemas/admin-taxonomy";
import { scentNoteService } from "../../../../services/admin-taxonomy.service";
import { auditContext } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-scent-notes");
  const input = await parseBody(event, taxonomyInputSchema);
  const record = await scentNoteService.create({ db: useDb() }, auditContext(event, actor), input);
  setResponseStatus(event, 201);
  return record;
});
