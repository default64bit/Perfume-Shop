import { NEEDS_ATTENTION_KEY, ORDER_PIPELINE_KEY, PAYMENT_HEALTH_KEY, SALES_SUMMARY_KEY, SALES_TREND_KEY } from "../../../../../../shared/constants/dashboard-modules";
import { getNeedsAttention, getOrderPipeline, getPaymentHealth, getSalesSummary, getSalesTrend } from "../../../../../services/admin-dashboard.service";
import { DomainError } from "../../../../../utils/domain-errors";
import { requireAdmin } from "../../../../../utils/require-auth";

// One Dashboard module's data (`.specs/admin-analytics/spec.md`). Every request re-checks the module's own
// permission in the service; Needs attention answers with the rows the admin may see, live and uncached, and
// 403 when there are none. The other modules join as their slices land.
export default defineEventHandler(async (event) => {
  const actor = await requireAdmin(event);
  const moduleKey = getRouterParam(event, "moduleKey");
  if (moduleKey === NEEDS_ATTENTION_KEY) return getNeedsAttention({ db: useDb() }, actor);
  if (moduleKey === SALES_SUMMARY_KEY) return getSalesSummary({ db: useDb() }, actor, getQuery(event).range);
  if (moduleKey === SALES_TREND_KEY) return getSalesTrend({ db: useDb() }, actor, getQuery(event).range);
  if (moduleKey === ORDER_PIPELINE_KEY) return getOrderPipeline({ db: useDb() }, actor, getQuery(event).range);
  if (moduleKey === PAYMENT_HEALTH_KEY) return getPaymentHealth({ db: useDb() }, actor, getQuery(event).range);
  throw new DomainError(404, "Not Found", "not_found");
});
