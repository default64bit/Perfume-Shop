<script setup lang="ts">
import { IconTruckDelivery } from "@tabler/icons-vue";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminDashboardPreferences, useOrderPipeline, useSaveModuleRange } from "~/composables/admin/useAdminDashboard";
import { useOpenReportLink } from "~/composables/admin/useAdminReports";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { dashboardModule, ORDER_PIPELINE_KEY } from "~~/shared/constants/dashboard-modules";
import type { ModuleRangeKey } from "~~/shared/constants/analytics";
import { waitingAge } from "~~/shared/utils/waiting-age";
import DashboardModuleCard from "./DashboardModuleCard.vue";
import DashboardRangeMenu from "./DashboardRangeMenu.vue";
import OrderPipelineStatusRow from "./OrderPipelineStatusRow.vue";
import SalesSummaryFigure from "./SalesSummaryFigure.vue";

// Order pipeline (admin-dashboard spec "Modules"): the orders in each state and the oldest paid order still
// waiting are "now" (they ignore the range and show no change); the median hours from paid to shipped follows
// the module's range. The oldest figure opens Orders (paid, oldest first); each state opens Orders on that state.
defineProps<{ index?: number }>();

const { t, num, localePath } = useAdminOrderFormat();
const definition = dashboardModule(ORDER_PIPELINE_KEY)!;
const preferences = useAdminDashboardPreferences();
const range = computed<ModuleRangeKey>(() => preferences.data.value?.ranges[ORDER_PIPELINE_KEY] ?? definition.defaultRange!);
const reportLink = useOpenReportLink("orders", range);
const query = useOrderPipeline(range);
const save = useSaveModuleRange();
const title = computed(() => t("admin.dashboard.modules.orderPipeline"));
const status = computed<"loading" | "error" | "ready">(() => (query.isError.value ? "error" : query.data.value ? "ready" : "loading"));
const choose = (next: ModuleRangeKey) => save.mutate({ moduleKey: ORDER_PIPELINE_KEY, range: next });
const camel = (key: string) => key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
const target = (state: string) => ({ path: localePath("/admin/orders"), query: { tab: "all", state } });
const oldestTarget = computed(() => ({ path: localePath("/admin/orders"), query: { tab: "all", state: "paid", sort: "oldest" } }));
const oldestAge = computed(() => {
  const at = query.data.value?.oldestPaidAt;
  if (!at) return null;
  const { unit, n } = waitingAge(at, new Date());
  return t(`admin.dashboard.needsAttention.age.${unit}`, { n: num(n) });
});
</script>

<template>
  <DashboardModuleCard
    :module-key="ORDER_PIPELINE_KEY"
    :title="title"
    :icon="IconTruckDelivery"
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
      <Skeleton v-for="n in 4" :key="n" class="h-5 w-full" />
    </template>
    <div v-if="query.data.value" class="grid gap-4">
      <ul data-slot="order-pipeline-statuses" :aria-label="t('admin.dashboard.orderPipeline.statuses')" class="m-0 grid list-none gap-0 p-0">
        <OrderPipelineStatusRow v-for="entry in query.data.value.statuses" :key="entry.state" :label="t(`admin.orders.states.${camel(entry.state)}`)" :count="entry.count" :to="target(entry.state)" :max="Math.max(...query.data.value.statuses.map((s) => s.count))" />
      </ul>
      <dl class="m-0 grid gap-4 border-t pt-4">
        <div data-slot="order-pipeline-oldest" class="flex flex-col gap-0.5">
          <dt class="text-muted-foreground text-xs">{{ t("admin.dashboard.orderPipeline.oldest") }}</dt>
          <dd class="m-0 text-xl font-semibold">
            <NuxtLink v-if="oldestAge" :to="oldestTarget" data-slot="order-pipeline-oldest-link" class="underline-offset-4 hover:underline">{{ oldestAge }}</NuxtLink>
            <template v-else>
              <span data-slot="order-pipeline-oldest-empty">—</span>
              <span class="text-muted-foreground block text-xs font-normal">{{ t("admin.dashboard.orderPipeline.noneWaiting") }}</span>
            </template>
          </dd>
        </div>
        <SalesSummaryFigure :label="t('admin.dashboard.orderPipeline.median')" kind="hours" :value="query.data.value.medianHoursToShip.current" :previous="query.data.value.medianHoursToShip.previous" />
      </dl>
    </div>
    <template #footer-link>
      <NuxtLink v-if="reportLink" :to="reportLink" data-slot="order-pipeline-report-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.reports.openReport") }}</NuxtLink>
      <NuxtLink v-else :to="localePath('/admin/orders')" data-slot="order-pipeline-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.dashboard.salesSummary.openOrders") }}</NuxtLink>
    </template>
  </DashboardModuleCard>
</template>
