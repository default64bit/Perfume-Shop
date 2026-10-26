import { scentNoteService } from "../../../../services/admin-taxonomy.service";
import { auditContext, uuidParam } from "../../../../utils/admin-handlers";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-scent-notes");
  await scentNoteService.remove({ db: useDb() }, auditContext(event, actor), uuidParam(event));
  setResponseStatus(event, 204);
  return null;
});
