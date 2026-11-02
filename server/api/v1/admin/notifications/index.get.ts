import { inboxListQuerySchema } from "../../../../../shared/schemas/admin-notifications";
import { listInbox } from "../../../../services/admin-inbox.service";
import { parseQuery } from "../../../../utils/parse-query";
import { requireAdmin } from "../../../../utils/require-auth";

// The admin's own inbox; any admin, no permission key. Only items they currently hold the permission for.
export default defineEventHandler(async (event) => {
  const actor = await requireAdmin(event);
  return listInbox({ db: useDb() }, actor, parseQuery(event, inboxListQuerySchema));
});
