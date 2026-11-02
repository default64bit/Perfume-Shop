import { CANCELLATIONS_KEY, CUSTOMERS_KEY, DISCOUNTS_PROMOTIONS_KEY, NEEDS_ATTENTION_KEY, NEW_ACCOUNTS_KEY, ORDER_PIPELINE_KEY, PAYMENT_HEALTH_KEY, REVIEWS_KEY, SALES_SUMMARY_KEY, SALES_TREND_KEY, TOP_PERFUMES_KEY, WALLET_KEY } from "../../../../../../shared/constants/dashboard-modules";
import { getCancellations, getCustomers, getDiscountsPromotions, getNeedsAttention, getNewAccounts, getOrderPipeline, getPaymentHealth, getReviewsModule, getSalesSummary, getSalesTrend, getTopPerfumes, getWalletModule } from "../../../../../services/admin-dashboard.service";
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
  if (moduleKey === TOP_PERFUMES_KEY) return getTopPerfumes({ db: useDb() }, actor, getQuery(event).range);
  if (moduleKey === CUSTOMERS_KEY) return getCustomers({ db: useDb() }, actor, getQuery(event).range);
  if (moduleKey === NEW_ACCOUNTS_KEY) return getNewAccounts({ db: useDb() }, actor, getQuery(event).range);
  if (moduleKey === CANCELLATIONS_KEY) return getCancellations({ db: useDb() }, actor, getQuery(event).range);
  if (moduleKey === WALLET_KEY) return getWalletModule({ db: useDb() }, actor, getQuery(event).range);
  if (moduleKey === DISCOUNTS_PROMOTIONS_KEY) return getDiscountsPromotions({ db: useDb() }, actor, getQuery(event).range);
  if (moduleKey === REVIEWS_KEY) return getReviewsModule({ db: useDb() }, actor, getQuery(event).range);
  throw new DomainError(404, "Not Found", "not_found");
});
