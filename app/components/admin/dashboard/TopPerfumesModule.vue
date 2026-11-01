<script setup lang="ts">
import { IconTrophy } from "@tabler/icons-vue";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminCan } from "~/composables/admin/useAdminCan";
import { useAdminDashboardPreferences, useSaveModuleRange, useTopPerfumes } from "~/composables/admin/useAdminDashboard";
import { useOpenReportLink } from "~/composables/admin/useAdminReports";
import { useChartStyle } from "~/composables/admin/useChartStyle";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { dashboardModule, TOP_PERFUMES_KEY } from "~~/shared/constants/dashboard-modules";
import type { ModuleRangeKey } from "~~/shared/constants/analytics";
import DashboardModuleCard from "./DashboardModuleCard.vue";
import DashboardRangeMenu from "./DashboardRangeMenu.vue";
import MicroBar from "./MicroBar.vue";

// Top perfumes (admin-dashboard spec "Modules"): the 5 perfumes with the most bottles sold (paid minus reversed in
// the range), with their Toman, under their current names. Archived perfumes are marked. A row links to the product
// page only for an admin with `view-products`; otherwise it is plain text.
defineProps<{ index?: number }>();

const { t, num, money, locale, localePath } = useAdminOrderFormat();
const can = useAdminCan();
const definition = dashboardModule(TOP_PERFUMES_KEY)!;
const chartStyle = useChartStyle();
const preferences = useAdminDashboardPreferences();
const range = computed<ModuleRangeKey>(() => preferences.data.value?.ranges[TOP_PERFUMES_KEY] ?? definition.defaultRange!);
const reportLink = useOpenReportLink("products", range);
const query = useTopPerfumes(range);
const save = useSaveModuleRange();
const title = computed(() => t("admin.dashboard.modules.topPerfumes"));
const status = computed<"loading" | "error" | "ready">(() => (query.isError.value ? "error" : query.data.value ? "ready" : "loading"));
const choose = (next: ModuleRangeKey) => save.mutate({ moduleKey: TOP_PERFUMES_KEY, range: next });
const nameOf = (name: { fa: string | null; en: string | null }) => (locale.value === "en" ? (name.en ?? name.fa) : (name.fa ?? name.en)) ?? "—";
</script>

<template>
  <DashboardModuleCard
    :module-key="TOP_PERFUMES_KEY"
    :title="title"
    :icon="IconTrophy"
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
      <Skeleton v-for="n in 5" :key="n" class="h-6 w-full" />
    </template>
    <template v-if="query.data.value">
      <p v-if="query.data.value.perfumes.length === 0" data-slot="top-perfumes-empty" class="text-muted-foreground m-0 text-sm">{{ t("admin.dashboard.topPerfumes.empty") }}</p>
      <ol v-else :key="range" data-slot="top-perfumes-list" class="m-0 grid list-none gap-2 p-0">
        <li v-for="(entry, position) in query.data.value.perfumes" :key="entry.perfumeId" data-slot="top-perfumes-row" class="flex items-center gap-3 text-sm">
          <span class="text-muted-foreground w-5 shrink-0 text-center tabular-nums" aria-hidden="true">{{ num(position + 1) }}</span>
          <span class="flex min-w-0 flex-1 flex-col gap-1">
          <span class="flex min-w-0 flex-wrap items-center gap-x-2">
            <NuxtLink v-if="can('view-products')" :to="localePath(`/admin/products/${entry.perfumeId}`)" data-slot="top-perfumes-link" class="truncate font-medium underline-offset-4 hover:underline">{{ nameOf(entry.name) }}</NuxtLink>
            <span v-else class="truncate font-medium">{{ nameOf(entry.name) }}</span>
            <span v-if="entry.archived" data-slot="top-perfumes-archived" class="bg-muted text-muted-foreground rounded px-1.5 py-0.5 text-xs">{{ t("admin.dashboard.topPerfumes.archived") }}</span>
          </span>
          <MicroBar v-if="chartStyle === 'pro'" :value="entry.bottles" :max="Math.max(...query.data.value.perfumes.map((p) => p.bottles))" />
          </span>
          <span class="flex shrink-0 flex-col items-end">
            <span class="font-semibold tabular-nums">{{ t("admin.dashboard.topPerfumes.bottles", { n: num(entry.bottles) }, entry.bottles) }}</span>
            <span class="text-muted-foreground text-xs tabular-nums">{{ money(entry.netSalesToman) }}</span>
          </span>
        </li>
      </ol>
    </template>
    <template #footer-link>
      <NuxtLink v-if="reportLink" :to="reportLink" data-slot="top-perfumes-report-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.reports.openReport") }}</NuxtLink>
      <NuxtLink v-else :to="localePath('/admin/orders')" data-slot="top-perfumes-link-orders" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.dashboard.salesSummary.openOrders") }}</NuxtLink>
    </template>
  </DashboardModuleCard>
</template>
