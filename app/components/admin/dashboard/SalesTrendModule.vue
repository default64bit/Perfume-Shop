<script setup lang="ts">
import { IconChartBar, IconTable } from "@tabler/icons-vue";
import { useIntersectionObserver } from "@vueuse/core";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminCan } from "~/composables/admin/useAdminCan";
import { useAdminDashboardPreferences, useSalesTrend, useSaveModuleRange } from "~/composables/admin/useAdminDashboard";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { dashboardModule, SALES_TREND_KEY } from "~~/shared/constants/dashboard-modules";
import type { ModuleRangeKey } from "~~/shared/constants/analytics";
import { bucketLabel, bucketPeriod } from "~~/shared/utils/chart-format";
import DashboardModuleCard from "./DashboardModuleCard.vue";
import DashboardRangeMenu from "./DashboardRangeMenu.vue";

// Sales trend (admin-dashboard spec "Modules"): Net sales per bucket as bars, negative days below zero, the
// bucket's paid orders in the tooltip. The chart is its own lazy chunk (chart.js + vue-chartjs), created only once
// this module scrolls into view after hydration; "View as table" shows the same data without it.
defineProps<{ index?: number }>();

const AsyncChart = defineAsyncComponent(() => import("~/components/admin/charts/SalesTrendChart.vue"));
const { t, money, num, localePath, locale } = useAdminOrderFormat();
const lang = computed<"fa" | "en">(() => (locale.value === "en" ? "en" : "fa"));
const definition = dashboardModule(SALES_TREND_KEY)!;
const preferences = useAdminDashboardPreferences();
const range = computed<ModuleRangeKey>(() => preferences.data.value?.ranges[SALES_TREND_KEY] ?? definition.defaultRange!);
const query = useSalesTrend(range);
const can = useAdminCan();
// "Open report" to the Sales report with this module's range, when the admin may open it; otherwise the source page.
const reportLink = computed(() => (can("view-analytics") && can("view-orders") ? { path: localePath("/admin/reports"), query: { report: "sales", ...(range.value === "last-30-days" ? {} : { range: range.value }) } } : null));
const save = useSaveModuleRange();
const title = computed(() => t("admin.dashboard.modules.salesTrend"));
const status = computed<"loading" | "error" | "ready">(() => (query.isError.value ? "error" : query.data.value ? "ready" : "loading"));
const choose = (next: ModuleRangeKey) => save.mutate({ moduleKey: SALES_TREND_KEY, range: next });
const RANGE_NAMES: Record<string, string> = { "last-7-days": "last7Days", "last-30-days": "last30Days", "this-month": "thisMonth", "last-month": "lastMonth" };

// Created when scrolled into view, after hydration (never during server rendering).
const host = ref<HTMLElement | null>(null);
const seen = ref(false);
const { stop } = useIntersectionObserver(host, ([entry]) => {
  if (entry?.isIntersecting) {
    seen.value = true;
    stop();
  }
});
const showTable = ref(false);
const minus = (text: string) => text.replace(/^-/, "−");
const allZero = computed(() => (query.data.value?.buckets ?? []).every((bucket) => bucket.netSales === 0 && bucket.paidOrders === 0));
const summary = computed(() => {
  const trend = query.data.value;
  if (!trend) return "";
  const rangeName = t(`admin.dashboard.range.${RANGE_NAMES[trend.range] ?? "last30Days"}`);
  if (allZero.value) return t("admin.dashboard.salesTrend.summaryEmpty", { range: rangeName });
  const highest = trend.buckets.reduce((best, bucket) => (bucket.netSales > best.netSales ? bucket : best), trend.buckets[0]!);
  return t("admin.dashboard.salesTrend.summary", { range: rangeName, total: minus(money(trend.totalNetSales)), highest: bucketLabel(highest, trend.bucketSize, lang.value) });
});
</script>

<template>
  <DashboardModuleCard
    :module-key="SALES_TREND_KEY"
    :title="title"
    :icon="IconChartBar"
    :status="status"
    :updated-at="query.dataUpdatedAt.value || undefined"
    :refreshing="query.isFetching.value"
    :index="index"
    @refresh="query.refetch()"
  >
    <template #header-actions>
      <Button type="button" variant="outline" size="sm" data-slot="sales-trend-view-toggle" :aria-pressed="showTable" @click="showTable = !showTable">
        <component :is="showTable ? IconChartBar : IconTable" class="size-4" aria-hidden="true" />
        {{ showTable ? t("admin.dashboard.salesTrend.viewAsChart") : t("admin.dashboard.salesTrend.viewAsTable") }}
      </Button>
      <DashboardRangeMenu :ranges="definition.ranges" :model-value="range" :module-title="title" @update:model-value="choose" />
    </template>
    <template #skeleton>
      <Skeleton class="h-56 w-full sm:h-64" />
    </template>
    <div v-if="query.data.value" ref="host" class="flex flex-col gap-2">
      <div v-if="showTable" class="overflow-x-auto">
        <table data-slot="sales-trend-table" class="w-full text-sm">
          <caption class="sr-only">{{ summary }}</caption>
          <thead>
            <tr class="text-muted-foreground text-start text-xs">
              <th scope="col" class="py-1 text-start font-medium">{{ t("admin.dashboard.salesTrend.period") }}</th>
              <th scope="col" class="py-1 text-end font-medium">{{ t("admin.dashboard.salesTrend.netSales") }}</th>
              <th scope="col" class="py-1 text-end font-medium">{{ t("admin.dashboard.salesTrend.paidOrders") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="bucket in query.data.value.buckets" :key="bucket.from" data-slot="sales-trend-row" class="border-t">
              <th scope="row" class="py-1 text-start font-normal">
                {{ bucketPeriod(bucket, lang) }}<span v-if="bucket.partial" class="text-muted-foreground"> ({{ t("admin.dashboard.salesTrend.soFar") }})</span>
              </th>
              <td class="py-1 text-end tabular-nums" dir="auto">{{ minus(money(bucket.netSales)) }}</td>
              <td class="py-1 text-end tabular-nums">{{ num(bucket.paidOrders) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <template v-else>
        <p v-if="allZero" data-slot="sales-trend-empty" class="text-muted-foreground m-0 text-sm">{{ t("admin.dashboard.salesTrend.empty") }}</p>
        <div v-if="!seen" data-slot="sales-trend-placeholder" class="bg-muted/40 h-56 w-full rounded-md sm:h-64" />
        <AsyncChart v-else :key="range" :trend="query.data.value" :summary="summary" :all-zero="allZero" />
      </template>
    </div>
    <template #footer-link>
      <NuxtLink v-if="reportLink" :to="reportLink" data-slot="sales-trend-report-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.reports.openReport") }}</NuxtLink>
      <NuxtLink v-else :to="localePath('/admin/orders')" data-slot="sales-trend-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.dashboard.salesSummary.openOrders") }}</NuxtLink>
    </template>
  </DashboardModuleCard>
</template>
