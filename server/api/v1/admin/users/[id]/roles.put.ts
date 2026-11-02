import { userRolesSchema } from "../../../../../../shared/schemas/admin-users";
import { setUserRoles } from "../../../../../services/admin-user-access.service";
import { auditContext, uuidParam } from "../../../../../utils/admin-handlers";
import { parseBody } from "../../../../../utils/parse-body";
import { requirePermission } from "../../../../../utils/require-auth";

// The whole set of roles the account should hold. From no role it is a promotion (the service also needs promote-admins).
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "manage-roles");
  const id = uuidParam(event);
  const { roleIds } = await parseBody(event, userRolesSchema);
  return setUserRoles({ db: useDb() }, actor, auditContext(event, actor), id, roleIds);
});
