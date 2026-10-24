import { listRoleOptions } from "../../../../services/admin-roles.service";
import { requireAnyPermission } from "../../../../utils/require-auth";

// Read-only lookup for the Users list's Role filter: open to the account and role viewers.
export default defineEventHandler(async (event) => {
  const actor = await requireAnyPermission(event, ["view-users", "view-roles"]);
  return listRoleOptions({ db: useDb() }, actor.isSuper);
});
