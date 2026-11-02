<script setup lang="ts">
import { IconChartBar } from "@tabler/icons-vue";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminCan } from "~/composables/admin/useAdminCan";
import { useAdminDashboardPreferences, useSalesSummary, useSaveModuleRange } from "~/composables/admin/useAdminDashboard";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { dashboardModule, SALES_SUMMARY_KEY } from "~~/shared/constants/dashboard-modules";
import type { ModuleRangeKey } from "~~/shared/constants/analytics";
import DashboardModuleCard from "./DashboardModuleCard.vue";
import DashboardRangeMenu from "./DashboardRangeMenu.vue";
import SalesSummaryFigure from "./SalesSummaryFigure.vue";

// Sales summary (admin-dashboard spec "Modules"): Net sales, Paid orders and Average order value of the chosen
// range, each with its change from the previous period. The range is the admin's saved choice (default Today);
// choosing another saves at once, applies optimistically and refetches this module, replaying its motion.
defineProps<{ index?: number }>();

const { t, localePath } = useAdminOrderFormat();
const definition = dashboardModule(SALES_SUMMARY_KEY)!;
const preferences = useAdminDashboardPreferences();
const range = computed<ModuleRangeKey>(() => preferences.data.value?.ranges[SALES_SUMMARY_KEY] ?? definition.defaultRange!);
const query = useSalesSummary(range);
const can = useAdminCan();
// "Open report" to the Sales report with this module's range, when the admin may open it; otherwise the source page.
const reportLink = computed(() => (can("view-analytics") && can("view-orders") ? { path: localePath("/admin/reports"), query: { report: "sales", ...(range.value === "last-30-days" ? {} : { range: range.value }) } } : null));
const save = useSaveModuleRange();
const title = computed(() => t("admin.dashboard.modules.salesSummary"));
const status = computed<"loading" | "error" | "ready">(() => (query.isError.value ? "error" : query.data.value ? "ready" : "loading"));
const choose = (next: ModuleRangeKey) => save.mutate({ moduleKey: SALES_SUMMARY_KEY, range: next });
</script>

<template>
  <DashboardModuleCard
    :module-key="SALES_SUMMARY_KEY"
    :title="title"
    :icon="IconChartBar"
    :status="status"
    :updated-at="query.dataUpdatedAt.value || undefined"
    :refreshing="query.isFetching.value"
    :index="index"
    @refresh="query.refetch()"
  >
    <template #header-actions>
      <DashboardRangeMenu :ranges="definition.ranges" :model-value="range" :module-title="title" @update:model-value="choose" />
    </template>
    <template #skeleton>
      <div v-for="n in 3" :key="n" class="grid gap-1.5">
        <Skeleton class="h-3 w-24" />
        <Skeleton class="h-6 w-full" />
      </div>
    </template>
    <dl v-if="query.data.value" :key="range" data-slot="sales-summary-figures" class="m-0 grid gap-4">
      <SalesSummaryFigure :label="t('admin.dashboard.salesSummary.netSales')" kind="money" :value="query.data.value.netSales.current" :previous="query.data.value.netSales.previous" />
      <SalesSummaryFigure :label="t('admin.dashboard.salesSummary.paidOrders')" kind="count" :value="query.data.value.paidOrders.current" :previous="query.data.value.paidOrders.previous" />
      <SalesSummaryFigure :label="t('admin.dashboard.salesSummary.averageOrderValue')" kind="money" :value="query.data.value.averageOrderValue.current" :previous="query.data.value.averageOrderValue.previous" />
    </dl>
    <template #footer-link>
      <NuxtLink v-if="reportLink" :to="reportLink" data-slot="sales-summary-report-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.reports.openReport") }}</NuxtLink>
      <NuxtLink v-else :to="localePath('/admin/orders')" data-slot="sales-summary-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.dashboard.salesSummary.openOrders") }}</NuxtLink>
    </template>
  </DashboardModuleCard>
</template>
