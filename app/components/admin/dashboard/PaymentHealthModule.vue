<script setup lang="ts">
import { IconShieldCheck } from "@tabler/icons-vue";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminDashboardPreferences, usePaymentHealth, useSaveModuleRange } from "~/composables/admin/useAdminDashboard";
import { useOpenReportLink } from "~/composables/admin/useAdminReports";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { dashboardModule, PAYMENT_HEALTH_KEY } from "~~/shared/constants/dashboard-modules";
import type { ModuleRangeKey } from "~~/shared/constants/analytics";
import DashboardModuleCard from "./DashboardModuleCard.vue";
import DashboardRangeMenu from "./DashboardRangeMenu.vue";
import PaymentRateFigure from "./PaymentRateFigure.vue";

// Payment health (admin-dashboard spec "Modules"): the payment completion rate and the bank-gateway success
// rate of orders, each with its change in percentage points from the previous period. Follows the module's range.
defineProps<{ index?: number }>();

const { t, localePath } = useAdminOrderFormat();
const definition = dashboardModule(PAYMENT_HEALTH_KEY)!;
const preferences = useAdminDashboardPreferences();
const range = computed<ModuleRangeKey>(() => preferences.data.value?.ranges[PAYMENT_HEALTH_KEY] ?? definition.defaultRange!);
const reportLink = useOpenReportLink("payments", range);
const query = usePaymentHealth(range);
const save = useSaveModuleRange();
const title = computed(() => t("admin.dashboard.modules.paymentHealth"));
const status = computed<"loading" | "error" | "ready">(() => (query.isError.value ? "error" : query.data.value ? "ready" : "loading"));
const choose = (next: ModuleRangeKey) => save.mutate({ moduleKey: PAYMENT_HEALTH_KEY, range: next });
</script>

<template>
  <DashboardModuleCard
    :module-key="PAYMENT_HEALTH_KEY"
    :title="title"
    :icon="IconShieldCheck"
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
    <dl v-if="query.data.value" :key="range" data-slot="payment-health-rates" class="m-0 grid gap-4">
      <PaymentRateFigure :label="t('admin.dashboard.paymentHealth.completion')" :value="query.data.value.completionRate.current" :previous="query.data.value.completionRate.previous" />
      <PaymentRateFigure :label="t('admin.dashboard.paymentHealth.gatewaySuccess')" :value="query.data.value.gatewaySuccessRate.current" :previous="query.data.value.gatewaySuccessRate.previous" />
    </dl>
    <template #footer-link>
      <NuxtLink v-if="reportLink" :to="reportLink" data-slot="payment-health-report-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.reports.openReport") }}</NuxtLink>
      <NuxtLink v-else :to="localePath('/admin/orders')" data-slot="payment-health-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.dashboard.salesSummary.openOrders") }}</NuxtLink>
    </template>
  </DashboardModuleCard>
</template>
