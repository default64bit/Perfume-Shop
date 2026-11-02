import { userReasonBodySchema } from "../../../../../../shared/schemas/admin-users";
import { disableUser } from "../../../../../services/admin-users.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// active to disabled: revokes every session and the admin Telegram binding. The body carries the internal reason (3 to 500 characters).
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "disable-users");
  const id = uuidParam(event);
  const { reason } = await parseBody(event, userReasonBodySchema);
  return disableUser({ db: useDb() }, actor, auditContext(event, actor), id, reason);
});
