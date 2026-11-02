<script setup lang="ts">
import { IconUsers } from "@tabler/icons-vue";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminDashboardPreferences, useCustomers, useSaveModuleRange } from "~/composables/admin/useAdminDashboard";
import { useOpenReportLink } from "~/composables/admin/useAdminReports";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { CUSTOMERS_KEY, dashboardModule } from "~~/shared/constants/dashboard-modules";
import type { ModuleRangeKey } from "~~/shared/constants/analytics";
import DashboardModuleCard from "./DashboardModuleCard.vue";
import DashboardRangeMenu from "./DashboardRangeMenu.vue";
import PaymentRateFigure from "./PaymentRateFigure.vue";
import SalesSummaryFigure from "./SalesSummaryFigure.vue";

// Customers (admin-dashboard spec "Modules"): new customers (their first-ever paid order falls in the range) and the
// returning-customer rate (buyers in the range who had paid before ÷ buyers), each with its change.
defineProps<{ index?: number }>();

const { t, localePath } = useAdminOrderFormat();
const definition = dashboardModule(CUSTOMERS_KEY)!;
const preferences = useAdminDashboardPreferences();
const range = computed<ModuleRangeKey>(() => preferences.data.value?.ranges[CUSTOMERS_KEY] ?? definition.defaultRange!);
const reportLink = useOpenReportLink("customers", range);
const query = useCustomers(range);
const save = useSaveModuleRange();
const title = computed(() => t("admin.dashboard.modules.customers"));
const status = computed<"loading" | "error" | "ready">(() => (query.isError.value ? "error" : query.data.value ? "ready" : "loading"));
const choose = (next: ModuleRangeKey) => save.mutate({ moduleKey: CUSTOMERS_KEY, range: next });
</script>

<template>
  <DashboardModuleCard
    :module-key="CUSTOMERS_KEY"
    :title="title"
    :icon="IconUsers"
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
      <div v-for="n in 2" :key="n" class="grid gap-1.5">
        <Skeleton class="h-3 w-24" />
        <Skeleton class="h-6 w-full" />
      </div>
    </template>
    <dl v-if="query.data.value" :key="range" data-slot="customers-figures" class="m-0 grid gap-4">
      <SalesSummaryFigure :label="t('admin.dashboard.customers.newCustomers')" kind="count" :value="query.data.value.newCustomers.current" :previous="query.data.value.newCustomers.previous" />
      <PaymentRateFigure :label="t('admin.dashboard.customers.returningRate')" :value="query.data.value.returningRate.current" :previous="query.data.value.returningRate.previous" :empty="t('admin.dashboard.customers.noBuyers')" />
    </dl>
    <template #footer-link>
      <NuxtLink v-if="reportLink" :to="reportLink" data-slot="customers-report-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.reports.openReport") }}</NuxtLink>
      <NuxtLink v-else :to="localePath('/admin/orders')" data-slot="customers-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.dashboard.salesSummary.openOrders") }}</NuxtLink>
    </template>
  </DashboardModuleCard>
</template>
