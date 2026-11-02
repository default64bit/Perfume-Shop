<script setup lang="ts">
import { IconCircleX } from "@tabler/icons-vue";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminDashboardPreferences, useCancellations, useSaveModuleRange } from "~/composables/admin/useAdminDashboard";
import { useOpenReportLink } from "~/composables/admin/useAdminReports";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { CANCELLATIONS_KEY, dashboardModule } from "~~/shared/constants/dashboard-modules";
import type { ModuleRangeKey } from "~~/shared/constants/analytics";
import DashboardModuleCard from "./DashboardModuleCard.vue";
import DashboardRangeMenu from "./DashboardRangeMenu.vue";
import PaymentRateFigure from "./PaymentRateFigure.vue";
import SalesSummaryFigure from "./SalesSummaryFigure.vue";

// Cancellations (admin-dashboard spec "Modules"): requests created in the range, the reason chosen most often and
// the cancelled-after-payment rate (orders reversed ÷ orders paid in the range). A rise is shown as the worse way.
defineProps<{ index?: number }>();

const { t, num, te, localePath } = useAdminOrderFormat();
const definition = dashboardModule(CANCELLATIONS_KEY)!;
const preferences = useAdminDashboardPreferences();
const range = computed<ModuleRangeKey>(() => preferences.data.value?.ranges[CANCELLATIONS_KEY] ?? definition.defaultRange!);
const reportLink = useOpenReportLink("cancellations", range);
const query = useCancellations(range);
const save = useSaveModuleRange();
const title = computed(() => t("admin.dashboard.modules.cancellations"));
const status = computed<"loading" | "error" | "ready">(() => (query.isError.value ? "error" : query.data.value ? "ready" : "loading"));
const choose = (next: ModuleRangeKey) => save.mutate({ moduleKey: CANCELLATIONS_KEY, range: next });
const camel = (key: string) => key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
const reasonLabel = (reason: string) => {
  const key = `profile.orders.dialog.cancellationForm.reasons.${camel(reason)}`;
  return te(key) ? t(key) : reason;
};
</script>

<template>
  <DashboardModuleCard
    :module-key="CANCELLATIONS_KEY"
    :title="title"
    :icon="IconCircleX"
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
    <dl v-if="query.data.value" :key="range" data-slot="cancellations-figures" class="m-0 grid gap-4">
      <SalesSummaryFigure :label="t('admin.dashboard.cancellations.requests')" kind="count" :value="query.data.value.requests.current" :previous="query.data.value.requests.previous" lower-is-better />
      <div data-slot="cancellations-top-reason" class="flex flex-col gap-0.5">
        <dt class="text-muted-foreground text-xs">{{ t("admin.dashboard.cancellations.topReason") }}</dt>
        <dd class="m-0 text-sm font-medium">
          <template v-if="query.data.value.topReason">
            {{ reasonLabel(query.data.value.topReason.reason) }}
            <span class="text-muted-foreground font-normal tabular-nums">({{ num(query.data.value.topReason.count) }})</span>
          </template>
          <template v-else>
            <span>—</span>
            <span class="text-muted-foreground block text-xs font-normal">{{ t("admin.dashboard.cancellations.noRequests") }}</span>
          </template>
        </dd>
      </div>
      <PaymentRateFigure
        :label="t('admin.dashboard.cancellations.afterPayment')"
        :value="query.data.value.cancelledAfterPaymentRate.current"
        :previous="query.data.value.cancelledAfterPaymentRate.previous"
        :empty="t('admin.dashboard.cancellations.noPaidOrders')"
        lower-is-better
      />
    </dl>
    <template #footer-link>
      <NuxtLink v-if="reportLink" :to="reportLink" data-slot="cancellations-report-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.reports.openReport") }}</NuxtLink>
      <NuxtLink v-else :to="localePath('/admin/cancellation-requests')" data-slot="cancellations-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.dashboard.cancellations.openRequests") }}</NuxtLink>
    </template>
  </DashboardModuleCard>
</template>
