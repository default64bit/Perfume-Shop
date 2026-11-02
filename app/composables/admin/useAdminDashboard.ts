import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { toast } from "vue-sonner";
import type { ModuleRangeKey } from "~~/shared/constants/analytics";
import type { Cancellations, ChartStyle, Customers, DashboardPreferences, DiscountsPromotions, NeedsAttentionModule, NewAccounts, OrderPipeline, PaymentHealth, ReviewsModule, SalesSummary, SalesTrend, TopPerfumes, WalletModule } from "~~/shared/schemas/admin-dashboard";
import { ADMIN_NAV_COUNTS_KEY } from "./useAdminNavCounts";

/** The Dashboard's preferences: one query for the layout, ranges and Chart style (admin-dashboard spec "Client data"). */
export const ADMIN_DASHBOARD_KEY = ["admin", "dashboard-preferences"] as const;
/**
 * Needs attention counts the same queues as the menu badges, so its key sits under the nav-counts key: every
 * mutation that moves a queue already invalidates `ADMIN_NAV_COUNTS_KEY`, which refreshes this module with it.
 */
export const NEEDS_ATTENTION_KEY = [...ADMIN_NAV_COUNTS_KEY, "needs-attention"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/** Client-only: a server-side run has no session cookie, so its 401 would show the session-ended dialog. */
export function useAdminDashboardPreferences() {
  return useQuery({
    queryKey: ADMIN_DASHBOARD_KEY,
    queryFn: () => request("/api/v1/admin/account/dashboard", { headers: { accept: "application/json" } }) as Promise<DashboardPreferences>,
    enabled: import.meta.client,
    staleTime: 60_000,
    retry: false,
  });
}

/**
 * The Needs attention module: live counts, never cached (`gcTime: 0`, always stale), refetched when the window
 * regains focus and after a queue mutation, and never polled.
 */
export function useNeedsAttention() {
  return useQuery({
    queryKey: NEEDS_ATTENTION_KEY,
    queryFn: () => request("/api/v1/admin/analytics/modules/needs-attention", { headers: { accept: "application/json" } }) as Promise<NeedsAttentionModule>,
    enabled: import.meta.client,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: false,
    refetchInterval: false,
    retry: false,
  });
}

/** One period module's data: it follows its range, is fresh for 60 s (the server caches for as long) and refetches on focus. */
export const salesSummaryKey = (range: string) => ["admin", "analytics", "sales-summary", range] as const;

export function useSalesSummary(range: Ref<ModuleRangeKey>) {
  return useQuery({
    queryKey: computed(() => salesSummaryKey(range.value)),
    queryFn: () => request("/api/v1/admin/analytics/modules/sales-summary", { query: { range: range.value }, headers: { accept: "application/json" } }) as Promise<SalesSummary>,
    enabled: import.meta.client,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    refetchInterval: false,
    retry: false,
  });
}

/** Under the nav-counts key, so every mutation that moves an order refreshes the pipeline's live figures with the badges. */
export const salesTrendKey = (range: string) => ["admin", "analytics", "sales-trend", range] as const;

/** Net sales per bucket; a background refetch (focus) updates the chart in place. */
export function useSalesTrend(range: Ref<ModuleRangeKey>) {
  return useQuery({
    queryKey: computed(() => salesTrendKey(range.value)),
    queryFn: () => request("/api/v1/admin/analytics/modules/sales-trend", { query: { range: range.value }, headers: { accept: "application/json" } }) as Promise<SalesTrend>,
    enabled: import.meta.client,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    refetchInterval: false,
    retry: false,
  });
}

export const orderPipelineKey = (range: string) => [...ADMIN_NAV_COUNTS_KEY, "order-pipeline", range] as const;

/**
 * The Order pipeline: its "now" figures (orders in each state, the oldest paid order) are live on the server,
 * so a refetch is always allowed; the median follows the range.
 */
export function useOrderPipeline(range: Ref<ModuleRangeKey>) {
  return useQuery({
    queryKey: computed(() => orderPipelineKey(range.value)),
    queryFn: () => request("/api/v1/admin/analytics/modules/order-pipeline", { query: { range: range.value }, headers: { accept: "application/json" } }) as Promise<OrderPipeline>,
    enabled: import.meta.client,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: false,
    retry: false,
  });
}

export const paymentHealthKey = (range: string) => ["admin", "analytics", "payment-health", range] as const;

export function usePaymentHealth(range: Ref<ModuleRangeKey>) {
  return useQuery({
    queryKey: computed(() => paymentHealthKey(range.value)),
    queryFn: () => request("/api/v1/admin/analytics/modules/payment-health", { query: { range: range.value }, headers: { accept: "application/json" } }) as Promise<PaymentHealth>,
    enabled: import.meta.client,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    refetchInterval: false,
    retry: false,
  });
}

/** A period module that is fine to serve for 60 s: it follows its range, refetches on focus and is never polled. */
function periodModule<T>(moduleKey: string, range: Ref<ModuleRangeKey>, staleTime = 60_000) {
  return useQuery({
    queryKey: computed(() => ["admin", "analytics", moduleKey, range.value] as const),
    queryFn: () => request(`/api/v1/admin/analytics/modules/${moduleKey}`, { query: { range: range.value }, headers: { accept: "application/json" } }) as Promise<T>,
    enabled: import.meta.client,
    staleTime,
    refetchOnWindowFocus: true,
    refetchInterval: false,
    retry: false,
  });
}

export const useTopPerfumes = (range: Ref<ModuleRangeKey>) => periodModule<TopPerfumes>("top-perfumes", range);
export const useCustomers = (range: Ref<ModuleRangeKey>) => periodModule<Customers>("customers", range);
export const useNewAccounts = (range: Ref<ModuleRangeKey>) => periodModule<NewAccounts>("new-accounts", range, 0); // its total is live
export const useCancellations = (range: Ref<ModuleRangeKey>) => periodModule<Cancellations>("cancellations", range);
export const useWalletModule = (range: Ref<ModuleRangeKey>) => periodModule<WalletModule>("wallet", range, 0); // owed and held are live
export const useDiscountsPromotions = (range: Ref<ModuleRangeKey>) => periodModule<DiscountsPromotions>("discounts-promotions", range);
export const useReviewsModule = (range: Ref<ModuleRangeKey>) => periodModule<ReviewsModule>("reviews", range);

/**
 * Saves a module's range at once. The choice applies optimistically to the cached preferences; when the save
 * fails the previous preferences come back and an error toast shows (admin-dashboard spec "Range menu").
 */
export function useSaveModuleRange() {
  const queryClient = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: ({ moduleKey, range }: { moduleKey: string; range: ModuleRangeKey }) =>
      request(`/api/v1/admin/account/dashboard/ranges/${moduleKey}`, { method: "PUT", body: { range } }) as Promise<{ range: ModuleRangeKey }>,
    onMutate: async ({ moduleKey, range }) => {
      await queryClient.cancelQueries({ queryKey: ADMIN_DASHBOARD_KEY });
      const previous = queryClient.getQueryData<DashboardPreferences>(ADMIN_DASHBOARD_KEY);
      if (previous) queryClient.setQueryData<DashboardPreferences>(ADMIN_DASHBOARD_KEY, { ...previous, ranges: { ...previous.ranges, [moduleKey]: range } });
      return { previous };
    },
    onError: (_error, _input, context) => {
      if (context?.previous) queryClient.setQueryData(ADMIN_DASHBOARD_KEY, context.previous);
      toast.error(t("admin.dashboard.range.saveFailed"));
    },
  });
}

/**
 * Saves the Chart style at once, outside Customize too. The choice applies optimistically to the cached preferences (so
 * every chart redraws immediately); when the save fails the previous preferences come back and an error toast shows.
 */
export function useSaveChartStyle() {
  const queryClient = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: ({ chartStyle }: { chartStyle: ChartStyle }) => request("/api/v1/admin/account/dashboard/chart-style", { method: "PUT", body: { chartStyle } }) as Promise<{ chartStyle: ChartStyle }>,
    onMutate: async ({ chartStyle }) => {
      await queryClient.cancelQueries({ queryKey: ADMIN_DASHBOARD_KEY });
      const previous = queryClient.getQueryData<DashboardPreferences>(ADMIN_DASHBOARD_KEY);
      if (previous) queryClient.setQueryData<DashboardPreferences>(ADMIN_DASHBOARD_KEY, { ...previous, chartStyle });
      return { previous };
    },
    onError: (_error, _input, context) => {
      if (context?.previous) queryClient.setQueryData(ADMIN_DASHBOARD_KEY, context.previous);
      toast.error(t("admin.dashboard.chartStyle.saveFailed"));
    },
  });
}
