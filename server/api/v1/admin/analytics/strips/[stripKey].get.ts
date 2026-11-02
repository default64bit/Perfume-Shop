import { getStrip } from "../../../../../services/admin-strips.service";
import { requireAdmin } from "../../../../../utils/require-auth";

// One page's analytics strip (`.specs/admin-analytics/spec.md` "API contract"): the page's own permission, not
// `view-analytics`; an unknown key is 404 `not_found`, a slow query 503 `analytics_timeout`.
export default defineEventHandler(async (event) => {
  const actor = await requireAdmin(event);
  setResponseHeader(event, "Cache-Control", "private, no-store");
  return getStrip({ db: useDb() }, actor, getRouterParam(event, "stripKey"), getQuery(event));
});
