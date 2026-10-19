import { adminListQuerySchema } from "../../../../../shared/schemas/admin-list";
import { listAdminBrands } from "../../../../services/admin-brands.service";
import { parseQuery } from "../../../../utils/parse-query";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  await requirePermission(event, "manage-brands");
  return listAdminBrands({ db: useDb() }, parseQuery(event, adminListQuerySchema));
});
