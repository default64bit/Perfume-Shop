import { userCreateSchema } from "../../../../../shared/schemas/admin-users";
import { createUser } from "../../../../services/admin-user-access.service";
import { auditContext } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

// Creates a shopper, or an admin when `roleIds` is given (the service then also needs promote-admins and manage-roles).
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "create-users");
  const body = await parseBody(event, userCreateSchema);
  const created = await createUser({ db: useDb() }, actor, auditContext(event, actor), body);
  setResponseStatus(event, 201);
  return created;
});
