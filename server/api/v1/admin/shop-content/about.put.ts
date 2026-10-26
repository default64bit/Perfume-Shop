import { aboutSaveSchema } from "../../../../../shared/schemas/admin-shop-content";
import { saveAbout } from "../../../../services/admin-shop-content.service";
import { auditContext, imageOwnerDeps } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

// The whole About document (`409 stale_content` when the record moved on, `422 unsupported_content` for a body the sanitizer changed).
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-shop-content");
  const input = await parseBody(event, aboutSaveSchema);
  return saveAbout(imageOwnerDeps(), auditContext(event, actor), input);
});
