import { setInboxRead } from "../../../../../services/admin-inbox.service";
import { uuidParam } from "../../../../../utils/admin-handlers";
import { requireAdmin } from "../../../../../utils/require-auth";

export default defineEventHandler(async (event) => {
  const actor = await requireAdmin(event);
  return setInboxRead({ db: useDb() }, actor, uuidParam(event), false);
});
