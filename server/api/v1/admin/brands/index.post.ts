import { brandInputSchema } from "../../../../../shared/schemas/admin-brands";
import { createBrand } from "../../../../services/admin-brands.service";
import { auditContext, brandDeps } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-brands");
  const input = await parseBody(event, brandInputSchema);
  const brand = await createBrand(brandDeps(), auditContext(event, actor), input);
  setResponseStatus(event, 201);
  return brand;
});
