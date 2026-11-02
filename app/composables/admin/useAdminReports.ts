import { useQuery } from "@tanstack/vue-query";
import { REPORT_ANALYTICS_PERMISSION, REPORT_PERMISSIONS, type ReportKey } from "~~/shared/constants/analytics";
import { useAdminCan } from "./useAdminCan";
import { useAdminOrderFormat } from "./useAdminOrderFormat";
import type { AnyReport } from "~~/shared/schemas/admin-analytics";
import { reportApiQuery, type ReportToolbarState } from "~~/shared/utils/report-query";

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/** One report: a single request per report and range (`.specs/admin-analytics/spec.md` "Reports page layout"). Refetches on focus, never on a timer. */
export function useAdminReport<T = AnyReport>(report: Ref<ReportKey | null>, state: Ref<ReportToolbarState>) {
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

/**
 * The "Open report" link of a Dashboard module's footer: the Reports page on the module's report with the module's range,
 * when the admin holds `view-analytics` and that report's key (`.specs/admin-dashboard/spec.md` "Header and footer").
 */
export function useOpenReportLink(report: ReportKey, range: MaybeRefOrGetter<string>) {
  const can = useAdminCan();
  const { localePath } = useAdminOrderFormat();
  return computed(() => {
    if (!can(REPORT_ANALYTICS_PERMISSION) || !can(REPORT_PERMISSIONS[report])) return null;
    const value = toValue(range);
    return { path: localePath("/admin/reports"), query: { report, ...(value === "last-30-days" ? {} : { range: value }) } };
  });
}
