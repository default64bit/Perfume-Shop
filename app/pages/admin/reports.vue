<script setup lang="ts">
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import ReportsNav from "~/components/admin/reports/ReportsNav.vue";
import ReportsToolbar from "~/components/admin/reports/ReportsToolbar.vue";
import CancellationsReport from "~/components/admin/reports/CancellationsReport.vue";
import CustomersReport from "~/components/admin/reports/CustomersReport.vue";
import DiscountsReport from "~/components/admin/reports/DiscountsReport.vue";
import OrdersReport from "~/components/admin/reports/OrdersReport.vue";
import PaymentsReport from "~/components/admin/reports/PaymentsReport.vue";
import ProductsReport from "~/components/admin/reports/ProductsReport.vue";
import SalesReport from "~/components/admin/reports/SalesReport.vue";
import WalletReport from "~/components/admin/reports/WalletReport.vue";
import { useAdminCan } from "~/composables/admin/useAdminCan";
import { useAdminReport } from "~/composables/admin/useAdminReports";
import { ADMIN_NAV_ICONS, ADMIN_NAV_HUES } from "~/components/admin/admin-nav-icons";
import { allowedReports, isReportKey, type ReportKey } from "~~/shared/constants/analytics";
import type { CancellationsReport as CancellationsData, CustomersReport as CustomersData, DiscountsReport as DiscountsData, OrdersReport as OrdersData, PaymentsReport as PaymentsData, ProductsReport as ProductsData, SalesReport as SalesData, WalletReport as WalletData } from "~~/shared/schemas/admin-analytics";
import { dayNumber } from "~~/shared/utils/business-calendar";
import { buildReportToolbarQuery, parseReportToolbar, REPORT_QUERY_KEYS, type ReportToolbarState } from "~~/shared/utils/report-query";

// Reports (admin-analytics spec "Reports page layout", "Reports permissions"): the reports the admin may open, one at a
// time, chosen by `?report=` (an unknown or forbidden value falls back to the first allowed report). The toolbar state
// (range, bucket, comparison) lives in the URL, is written with `replace` and carries over when switching reports.
definePageMeta({ permission: "view-analytics" });

const { t } = useI18n();
useHead({ title: () => t("admin.nav.items.reports") });
const can = useAdminCan();
const route = useRoute();
const router = useRouter();
const reports = computed(() => allowedReports(can));
const requested = computed(() => (Array.isArray(route.query.report) ? route.query.report[0] : route.query.report));
const current = computed<ReportKey | null>(() => (isReportKey(requested.value) && reports.value.includes(requested.value) ? requested.value : (reports.value[0] ?? null)));
const state = computed(() => parseReportToolbar(route.query));
const carried = computed(() => buildReportToolbarQuery(state.value));
const query = useAdminReport(current, state);

const days = computed(() => {
  const report = query.data.value;
  if (report) return dayNumber(report.period.to) - dayNumber(report.period.from) + 1;
  return state.value.range.kind === "custom" ? dayNumber(state.value.range.to) - dayNumber(state.value.range.from) + 1 : 30;
});
function setState(next: ReportToolbarState) {
  const others = Object.fromEntries(Object.entries(route.query).filter(([key]) => !(REPORT_QUERY_KEYS as readonly string[]).includes(key)));
  return router.replace({ query: { ...others, ...buildReportToolbarQuery(next) } });
}
const hue = ADMIN_NAV_HUES.reports;
const Icon = ADMIN_NAV_ICONS.reports;
</script>

<template>
  <div data-slot="reports-page" class="flex flex-col gap-4">
    <header class="flex items-center gap-3">
      <span class="text-foreground inline-flex size-9 items-center justify-center rounded-lg bg-[hsl(var(--admin-hue)_16%_42%/33%)]" :style="{ '--admin-hue': hue }" aria-hidden="true">
        <component :is="Icon" class="size-5" />
      </span>
      <h1 class="m-0 text-xl font-semibold">{{ t("admin.nav.items.reports") }}</h1>
    </header>

    <p v-if="!current" data-slot="reports-none" class="text-muted-foreground m-0">{{ t("admin.reports.noneAllowed") }}</p>
    <div v-else class="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <ReportsNav :reports="reports" :current="current" :query="carried" />
      <section class="flex min-w-0 flex-col gap-4" :aria-label="t(`admin.reports.names.${current}`)">
        <h2 class="m-0 text-lg font-semibold" data-slot="reports-title">{{ t(`admin.reports.names.${current}`) }}</h2>
        <ReportsToolbar
          :state="state"
          :period="query.data.value?.period ?? null"
          :days="days"
          :updated-at="query.dataUpdatedAt.value || undefined"
          :refreshing="query.isFetching.value"
          @update:state="setState"
          @refresh="query.refetch()"
        />
        <div v-if="query.isError.value" data-slot="reports-error" role="alert" class="flex flex-wrap items-center gap-3 rounded-lg border p-4">
          <span>{{ t("admin.reports.states.error") }}</span>
          <Button type="button" variant="outline" size="sm" data-slot="reports-retry" @click="query.refetch()">{{ t("admin.reports.states.retry") }}</Button>
        </div>
        <div v-else-if="!query.data.value" data-slot="reports-loading" role="status" :aria-label="t('admin.reports.states.loading')" class="flex flex-col gap-4">
          <div class="grid grid-cols-2 gap-4 lg:grid-cols-4"><Skeleton v-for="n in 4" :key="n" class="h-16" /></div>
          <Skeleton class="h-64 w-full" />
          <Skeleton class="h-40 w-full" />
        </div>
        <SalesReport v-else-if="current === 'sales'" :report="query.data.value as SalesData" :compare="state.compare" />
        <ProductsReport v-else-if="current === 'products'" :report="query.data.value as ProductsData" :compare="state.compare" />
        <CustomersReport v-else-if="current === 'customers'" :report="query.data.value as CustomersData" :compare="state.compare" />
        <OrdersReport v-else-if="current === 'orders'" :report="query.data.value as OrdersData" :compare="state.compare" />
        <PaymentsReport v-else-if="current === 'payments'" :report="query.data.value as PaymentsData" :compare="state.compare" />
        <CancellationsReport v-else-if="current === 'cancellations'" :report="query.data.value as CancellationsData" :compare="state.compare" />
        <WalletReport v-else-if="current === 'wallet'" :report="query.data.value as WalletData" :compare="state.compare" />
        <DiscountsReport v-else-if="current === 'discounts'" :report="query.data.value as DiscountsData" :compare="state.compare" />
      </section>
    </div>
  </div>
</template>
