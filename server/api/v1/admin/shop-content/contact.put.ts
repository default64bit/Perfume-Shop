import { contactSaveSchema } from "../../../../../shared/schemas/admin-shop-content";
import { saveContact } from "../../../../services/admin-shop-content.service";
import { auditContext } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

// The whole Contact document (`409 stale_content` when the record moved on).
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-shop-content");
  const input = await parseBody(event, contactSaveSchema);
  return saveContact({ db: useDb() }, auditContext(event, actor), input);
});
