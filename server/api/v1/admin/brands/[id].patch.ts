import { brandInputSchema } from "../../../../../shared/schemas/admin-brands";
import { updateBrand } from "../../../../services/admin-brands.service";
import { auditContext, brandDeps, uuidParam } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-brands");
  const id = uuidParam(event);
  const input = await parseBody(event, brandInputSchema);
  return updateBrand(brandDeps(), auditContext(event, actor), id, input);
});
