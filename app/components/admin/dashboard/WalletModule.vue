<script setup lang="ts">
import { IconWallet } from "@tabler/icons-vue";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminCan } from "~/composables/admin/useAdminCan";
import { useAdminDashboardPreferences, useSaveModuleRange, useWalletModule } from "~/composables/admin/useAdminDashboard";
import { useOpenReportLink } from "~/composables/admin/useAdminReports";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { dashboardModule, WALLET_KEY } from "~~/shared/constants/dashboard-modules";
import type { ModuleRangeKey } from "~~/shared/constants/analytics";
import DashboardModuleCard from "./DashboardModuleCard.vue";
import DashboardRangeMenu from "./DashboardRangeMenu.vue";
import SalesSummaryFigure from "./SalesSummaryFigure.vue";

// Wallet (admin-dashboard spec "Modules"): the money the shop owes (posted balances) with the held part, which are
// "now" and ignore the range, then top-ups and wallet spent for the range. The flows are never added together.
defineProps<{ index?: number }>();

const { t, money, localePath } = useAdminOrderFormat();
const can = useAdminCan();
const definition = dashboardModule(WALLET_KEY)!;
const preferences = useAdminDashboardPreferences();
const range = computed<ModuleRangeKey>(() => preferences.data.value?.ranges[WALLET_KEY] ?? definition.defaultRange!);
const reportLink = useOpenReportLink("wallet", range);
const query = useWalletModule(range);
const save = useSaveModuleRange();
const title = computed(() => t("admin.dashboard.modules.wallet"));
const status = computed<"loading" | "error" | "ready">(() => (query.isError.value ? "error" : query.data.value ? "ready" : "loading"));
const choose = (next: ModuleRangeKey) => save.mutate({ moduleKey: WALLET_KEY, range: next });
</script>

<template>
  <DashboardModuleCard
    :module-key="WALLET_KEY"
    :title="title"
    :icon="IconWallet"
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
      <Skeleton v-for="n in 4" :key="n" class="h-6 w-full" />
    </template>
    <div v-if="query.data.value" class="grid gap-4">
      <dl data-slot="wallet-now" class="m-0 grid gap-1">
        <dt class="text-muted-foreground text-xs">{{ t("admin.dashboard.wallet.owed") }}</dt>
        <dd data-slot="wallet-owed" class="m-0 text-xl font-semibold tabular-nums" dir="auto">{{ money(query.data.value.owedToman) }}</dd>
        <dd data-slot="wallet-held" class="text-muted-foreground m-0 text-xs tabular-nums">{{ t("admin.dashboard.wallet.held", { amount: money(query.data.value.heldToman) }) }}</dd>
      </dl>
      <dl :key="range" data-slot="wallet-flows" class="m-0 grid gap-4 border-t pt-4">
        <SalesSummaryFigure :label="t('admin.dashboard.wallet.topUps')" kind="money" :value="query.data.value.topUps.current" :previous="query.data.value.topUps.previous" />
        <SalesSummaryFigure :label="t('admin.dashboard.wallet.spent')" kind="money" :value="query.data.value.spent.current" :previous="query.data.value.spent.previous" />
      </dl>
    </div>
    <template v-if="reportLink || can('view-wallets')" #footer-link>
      <NuxtLink v-if="reportLink" :to="reportLink" data-slot="wallet-report-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.reports.openReport") }}</NuxtLink>
      <NuxtLink v-else-if="can('view-wallets')" :to="localePath('/admin/wallets')" data-slot="wallet-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.dashboard.wallet.openWallets") }}</NuxtLink>
    </template>
  </DashboardModuleCard>
</template>
