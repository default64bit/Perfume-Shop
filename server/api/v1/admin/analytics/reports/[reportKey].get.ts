import { getReport } from "../../../../../services/admin-reports.service";
import { requireAdmin } from "../../../../../utils/require-auth";

// One Reports page report (`.specs/admin-analytics/spec.md` "API contract"): `view-analytics` plus the report's own
// permission, an unknown key is 404 `not_found`, an invalid custom range 422 `invalid_range`, a slow query 503
// `analytics_timeout`. Unknown `range` and `by` values fall back to the defaults.
export default defineEventHandler(async (event) => {
  const actor = await requireAdmin(event);
  setResponseHeader(event, "Cache-Control", "private, no-store");
  return getReport({ db: useDb() }, actor, getRouterParam(event, "reportKey"), getQuery(event));
});
