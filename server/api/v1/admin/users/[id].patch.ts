import { userNamesSchema } from "../../../../../shared/schemas/admin-users";
import { updateUserNames } from "../../../../services/admin-users.service";
import { auditContext, uuidParam } from "../../../../utils/admin-handlers";
import { parseBody } from "../../../../utils/parse-body";
import { requirePermission } from "../../../../utils/require-auth";

// Edits the two names only; the phone is changed by its owner.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "edit-users");
  const id = uuidParam(event);
  const names = await parseBody(event, userNamesSchema);
  return updateUserNames({ db: useDb() }, auditContext(event, actor), id, names);
});
