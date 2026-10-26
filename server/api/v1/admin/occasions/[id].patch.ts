import { taxonomyInputSchema } from "../../../../../shared/schemas/admin-taxonomy";
import { occasionService } from "../../../../services/admin-taxonomy.service";
import { auditContext, uuidParam } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-occasions");
  const id = uuidParam(event);
  const input = await parseBody(event, taxonomyInputSchema);
  return occasionService.update({ db: useDb() }, auditContext(event, actor), id, input);
});
