import { bottleSizeListQuerySchema } from "../../../../../shared/schemas/admin-bottle-sizes";
import { listAdminBottleSizes } from "../../../../services/admin-bottle-sizes.service";
import { parseQuery } from "../../../../utils/parse-query";
import { requirePermission } from "../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  await requirePermission(event, "manage-bottle-sizes");
  return listAdminBottleSizes({ db: useDb() }, parseQuery(event, bottleSizeListQuerySchema));
});
