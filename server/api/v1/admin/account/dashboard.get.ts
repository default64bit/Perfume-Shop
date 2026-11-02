import { getDashboard } from "../../../../services/admin-dashboard.service";
import { requireAdmin } from "../../../../utils/require-auth";

// The Dashboard needs no page permission: any admin reads their own layout, filtered by what their role may see.
// A non-admin gets 403. The handler only ever touches the caller's own row; no admin id appears in the URL.
export default defineEventHandler(async (event) => {
  const actor = await requireAdmin(event);
  return getDashboard({ db: useDb() }, actor);
});
