import { adminOptionsQuerySchema } from "../../../../../shared/schemas/admin-options";
import { brandOptions } from "../../../../services/admin-brands.service";
import { parseQuery } from "../../../../utils/parse-query";
import { requireAnyPermission } from "../../../../utils/require-auth";

// Read-only lookup for pickers and filters: open to the product permissions and to brand managers.
export default defineEventHandler(async (event) => {
  await requireAnyPermission(event, ["view-products", "create-products", "edit-products", "manage-brands"]);
  return brandOptions({ db: useDb(), mediaBaseUrl: useRuntimeConfig().public.mediaBaseUrl }, parseQuery(event, adminOptionsQuerySchema));
});
