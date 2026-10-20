import { bottleSizeInputSchema } from "../../../../../shared/schemas/admin-bottle-sizes";
import { createBottleSize } from "../../../../services/admin-bottle-sizes.service";
import { auditContext } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-bottle-sizes");
  const input = await parseBody(event, bottleSizeInputSchema);
  const size = await createBottleSize({ db: useDb() }, auditContext(event, actor), input);
  setResponseStatus(event, 201);
  return size;
});
