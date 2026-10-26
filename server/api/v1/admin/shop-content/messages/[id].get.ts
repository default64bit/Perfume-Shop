import { getAdminContactMessage } from "../../../../../services/admin-contact-messages.service";
import { uuidParam } from "../../../../../utils/admin-handlers";
import { requirePermission } from "../../../../../utils/require-auth";

// One message in full, for the Sheet: private, never cached, never audited.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "manage-shop-content");
  return getAdminContactMessage({ db: useDb() }, uuidParam(event));
});
