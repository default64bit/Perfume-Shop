import { userReasonBodySchema } from "../../../../../../shared/schemas/admin-users";
import { demoteUser } from "../../../../../services/admin-user-access.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requireAllPermissions } from "../../../../../utils/require-auth";

// Removes every role and revokes every session. The body carries the internal reason (3 to 500 characters).
export default defineEventHandler(async (event) => {
  const actor = await requireAllPermissions(event, ["demote-admins", "manage-roles"]);
  const id = uuidParam(event);
  const { reason } = await parseBody(event, userReasonBodySchema);
  return demoteUser({ db: useDb() }, actor, auditContext(event, actor), id, reason);
});
