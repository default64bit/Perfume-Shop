import { getNavCounts } from "../../../services/admin-nav-counts.service";
import { requireAdmin } from "../../../utils/require-auth";

// The bell's count and the side menu's queue counts, never part of the session read. Any admin may ask: they
// always get `inboxUnread`, and a queue count only for a permission they hold.
export default defineEventHandler(async (event) => {
  const actor = await requireAdmin(event);
  return getNavCounts({ db: useDb() }, actor);
});
