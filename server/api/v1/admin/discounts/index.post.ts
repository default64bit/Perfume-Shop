import { discountCreateSchema } from "../../../../../shared/schemas/admin-discounts";
import { createDiscount } from "../../../../services/admin-discounts.service";
import { auditContext } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-discounts");
  const input = await parseBody(event, discountCreateSchema);
  const created = await createDiscount({ db: useDb() }, auditContext(event, actor), input);
  setResponseStatus(event, 201);
  return created;
});
