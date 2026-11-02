<script setup lang="ts">
import { IconUserPlus } from "@tabler/icons-vue";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminDashboardPreferences, useNewAccounts, useSaveModuleRange } from "~/composables/admin/useAdminDashboard";
import { useOpenReportLink } from "~/composables/admin/useAdminReports";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { dashboardModule, NEW_ACCOUNTS_KEY } from "~~/shared/constants/dashboard-modules";
import type { ModuleRangeKey } from "~~/shared/constants/analytics";
import AccountsSparkline from "./AccountsSparkline.vue";
import DashboardModuleCard from "./DashboardModuleCard.vue";
import DashboardRangeMenu from "./DashboardRangeMenu.vue";
import SalesSummaryFigure from "./SalesSummaryFigure.vue";

// New accounts (admin-dashboard spec "Modules"): accounts created in the range with their change, a daily
// sparkline (at least 7 days ending with the range) and the total number of accounts now.
defineProps<{ index?: number }>();

const { t, num, localePath } = useAdminOrderFormat();
const definition = dashboardModule(NEW_ACCOUNTS_KEY)!;
const preferences = useAdminDashboardPreferences();
const range = computed<ModuleRangeKey>(() => preferences.data.value?.ranges[NEW_ACCOUNTS_KEY] ?? definition.defaultRange!);
const reportLink = useOpenReportLink("customers", range);
const query = useNewAccounts(range);
const save = useSaveModuleRange();
const title = computed(() => t("admin.dashboard.modules.newAccounts"));
const status = computed<"loading" | "error" | "ready">(() => (query.isError.value ? "error" : query.data.value ? "ready" : "loading"));
const choose = (next: ModuleRangeKey) => save.mutate({ moduleKey: NEW_ACCOUNTS_KEY, range: next });
const counts = computed(() => query.data.value?.sparkline.map((entry) => entry.count) ?? []);
const spoken = computed(() => t("admin.dashboard.newAccounts.sparkline", { days: num(counts.value.length), total: num(counts.value.reduce((sum, n) => sum + n, 0)) }));
</script>

<template>
  <DashboardModuleCard
    :module-key="NEW_ACCOUNTS_KEY"
    :title="title"
    :icon="IconUserPlus"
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
      <Skeleton class="h-6 w-full" />
      <Skeleton class="h-10 w-full" />
      <Skeleton class="h-4 w-1/2" />
    </template>
    <div v-if="query.data.value" :key="range" class="grid gap-3">
      <dl class="m-0 grid gap-4">
        <SalesSummaryFigure :label="t('admin.dashboard.newAccounts.newAccounts')" kind="count" :value="query.data.value.newAccounts.current" :previous="query.data.value.newAccounts.previous" />
      </dl>
      <AccountsSparkline :counts="counts" :label="spoken" />
      <p data-slot="new-accounts-total" class="m-0 flex items-baseline justify-between gap-3 border-t pt-3 text-sm">
        <span class="text-muted-foreground">{{ t("admin.dashboard.newAccounts.total") }}</span>
        <span class="font-semibold tabular-nums">{{ num(query.data.value.totalAccounts) }}</span>
      </p>
    </div>
    <template #footer-link>
      <NuxtLink v-if="reportLink" :to="reportLink" data-slot="new-accounts-report-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.reports.openReport") }}</NuxtLink>
      <NuxtLink v-else :to="localePath('/admin/users')" data-slot="new-accounts-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.dashboard.newAccounts.openUsers") }}</NuxtLink>
    </template>
  </DashboardModuleCard>
</template>
