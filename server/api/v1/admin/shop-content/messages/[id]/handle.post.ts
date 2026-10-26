import { handleAdminContactMessage } from "../../../../../../services/admin-contact-messages.service";
import { auditContext, uuidParam } from "../../../../../../utils/admin-handlers";
import { requirePermission } from "../../../../../../utils/require-auth";

// new to handled; a repeat answers the current state. No body.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-shop-content");
  return handleAdminContactMessage({ db: useDb() }, actor, auditContext(event, actor), uuidParam(event));
});
