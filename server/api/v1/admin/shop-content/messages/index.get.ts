import { adminContactMessageListQuerySchema } from "../../../../../../shared/schemas/admin-contact-messages";
import { listAdminContactMessages } from "../../../../../services/admin-contact-messages.service";
import { parseQuery } from "../../../../../utils/parse-query";
import { requirePermission } from "../../../../../utils/require-auth";

// The Messages tab's list: private, never cached (every /api/v1 response outside the public allowlist is), and never audited.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "manage-shop-content");
  return listAdminContactMessages({ db: useDb() }, parseQuery(event, adminContactMessageListQuerySchema));
});
