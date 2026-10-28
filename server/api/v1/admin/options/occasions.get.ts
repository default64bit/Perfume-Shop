import { adminOptionsQuerySchema } from "../../../../../shared/schemas/admin-options";
import { occasionService } from "../../../../services/admin-taxonomy.service";
import { parseQuery } from "../../../../utils/parse-query";
import { requireAnyPermission } from "../../../../utils/require-auth";

// Read-only lookup for pickers and filters: open to the product permissions and to the record's managers.
export default defineEventHandler(async (event) => {
  await requireAnyPermission(event, ["view-products", "create-products", "edit-products", "manage-occasions"]);
  return occasionService.options({ db: useDb(), mediaBaseUrl: useRuntimeConfig().public.mediaBaseUrl }, parseQuery(event, adminOptionsQuerySchema));
});
