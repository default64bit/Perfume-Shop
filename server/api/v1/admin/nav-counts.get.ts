import { ADMIN_NAV_COUNT_PERMISSIONS } from "../../../../shared/constants/admin-nav";
import { getNavCounts } from "../../../services/admin-nav-counts.service";
import { requireAnyPermission } from "../../../utils/require-auth";

// Queue counts for the side menu, never part of the session read. An admin who owns no count gets 403.
export default defineEventHandler(async (event) => {
  const actor = await requireAnyPermission(event, Object.values(ADMIN_NAV_COUNT_PERMISSIONS));
  return getNavCounts({ db: useDb() }, actor);
});
