<script setup lang="ts">
import { IconTicket } from "@tabler/icons-vue";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminDashboardPreferences, useDiscountsPromotions, useSaveModuleRange } from "~/composables/admin/useAdminDashboard";
import { useOpenReportLink } from "~/composables/admin/useAdminReports";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { dashboardModule, DISCOUNTS_PROMOTIONS_KEY } from "~~/shared/constants/dashboard-modules";
import type { ModuleRangeKey } from "~~/shared/constants/analytics";
import DashboardModuleCard from "./DashboardModuleCard.vue";
import DashboardRangeMenu from "./DashboardRangeMenu.vue";
import SalesSummaryFigure from "./SalesSummaryFigure.vue";

// Discounts & promotions (admin-dashboard spec "Modules"): the discount given by codes and the savings from
// Promotions on orders paid in the range, and the 3 codes with the most paid redemptions.
defineProps<{ index?: number }>();

const { t, num, localePath } = useAdminOrderFormat();
const definition = dashboardModule(DISCOUNTS_PROMOTIONS_KEY)!;
const preferences = useAdminDashboardPreferences();
const range = computed<ModuleRangeKey>(() => preferences.data.value?.ranges[DISCOUNTS_PROMOTIONS_KEY] ?? definition.defaultRange!);
const reportLink = useOpenReportLink("discounts", range);
const query = useDiscountsPromotions(range);
const save = useSaveModuleRange();
const title = computed(() => t("admin.dashboard.modules.discountsPromotions"));
const status = computed<"loading" | "error" | "ready">(() => (query.isError.value ? "error" : query.data.value ? "ready" : "loading"));
const choose = (next: ModuleRangeKey) => save.mutate({ moduleKey: DISCOUNTS_PROMOTIONS_KEY, range: next });
</script>

<template>
  <DashboardModuleCard
    :module-key="DISCOUNTS_PROMOTIONS_KEY"
    :title="title"
    :icon="IconTicket"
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
    <div v-if="query.data.value" :key="range" class="grid gap-4">
      <dl data-slot="discounts-figures" class="m-0 grid gap-4 sm:grid-cols-2">
        <SalesSummaryFigure :label="t('admin.dashboard.discounts.given')" kind="money" :value="query.data.value.discountGiven.current" :previous="query.data.value.discountGiven.previous" />
        <SalesSummaryFigure :label="t('admin.dashboard.discounts.promotionSavings')" kind="money" :value="query.data.value.promotionSavings.current" :previous="query.data.value.promotionSavings.previous" />
      </dl>
      <div class="border-t pt-4">
        <h3 class="text-muted-foreground m-0 mb-2 text-xs font-normal">{{ t("admin.dashboard.discounts.topCodes") }}</h3>
        <p v-if="query.data.value.topCodes.length === 0" data-slot="discounts-empty" class="text-muted-foreground m-0 text-sm">{{ t("admin.dashboard.discounts.noCodes") }}</p>
        <ol v-else data-slot="discounts-top-codes" class="m-0 grid list-none gap-1 p-0">
          <li v-for="entry in query.data.value.topCodes" :key="entry.code" data-slot="discounts-code" class="flex items-center justify-between gap-3 text-sm">
            <bdi class="font-mono font-medium">{{ entry.code }}</bdi>
            <span class="text-muted-foreground tabular-nums">{{ t("admin.dashboard.discounts.redemptions", { n: num(entry.redemptions) }, entry.redemptions) }}</span>
          </li>
        </ol>
      </div>
    </div>
    <template #footer-link>
      <NuxtLink v-if="reportLink" :to="reportLink" data-slot="discounts-report-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.reports.openReport") }}</NuxtLink>
      <NuxtLink v-else :to="localePath('/admin/discounts')" data-slot="discounts-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.dashboard.discounts.openDiscounts") }}</NuxtLink>
    </template>
  </DashboardModuleCard>
</template>
