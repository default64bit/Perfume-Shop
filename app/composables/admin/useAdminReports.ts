import { useQuery } from "@tanstack/vue-query";
import type { ReportKey } from "~~/shared/constants/analytics";
import type { SalesReport } from "~~/shared/schemas/admin-analytics";
import { reportApiQuery, type ReportToolbarState } from "~~/shared/utils/report-query";

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/** One report: a single request per report and range (`.specs/admin-analytics/spec.md` "Reports page layout"). Refetches on focus, never on a timer. */
export function useAdminReport<T = SalesReport>(report: Ref<ReportKey | null>, state: Ref<ReportToolbarState>) {
  const params = computed(() => reportApiQuery(state.value));
  return useQuery({
    queryKey: computed(() => ["admin", "analytics", "reports", report.value, params.value] as const),
    queryFn: () => request(`/api/v1/admin/analytics/reports/${report.value}`, { query: params.value, headers: { accept: "application/json" } }) as Promise<T>,
    enabled: computed(() => import.meta.client && report.value !== null),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    refetchInterval: false,
    retry: false,
  });
}
