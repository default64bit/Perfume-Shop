<script setup lang="ts">
import ReportChartCard from "~/components/admin/reports/ReportChartCard.vue";
import ReportFigure from "~/components/admin/reports/ReportFigure.vue";
import ReportTable from "~/components/admin/reports/ReportTable.vue";
import { useReportView } from "~/composables/admin/useReportView";
import type { OrdersReport } from "~~/shared/schemas/admin-analytics";

// The Orders & fulfilment report (admin-analytics spec "Report contents"): payment completion, the median and 90th percentile
// time to ship, and the oldest unprocessed paid order (now, linking to Orders in state Paid, oldest first); paid orders per bucket;
// the orders in each status now (each row links to Orders on that state) and payment completion per bucket as a line.
const props = defineProps<{ report: OrdersReport; compare: boolean }>();
const { t, num, adminLink, age } = useReportView();
const camel = (key: string) => key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
const orders = (query: Record<string, string>) => adminLink("view-orders", "/admin/orders", query);
const oldest = computed(() => props.report.now.oldestPaidAt);
</script>

<template>
  <div data-slot="orders-report" class="flex min-w-0 flex-col gap-4">
    <div data-slot="report-figures" role="group" :aria-label="t('admin.reports.sales.figures')" class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <ReportFigure id="completion-rate" :label="t('admin.reports.orders.completionRate')" kind="percent" :value="report.figures.completionRate.current" :previous="report.figures.completionRate.previous" :empty-text="t('admin.reports.orders.noOrders')" />
      <ReportFigure id="median-ship" :label="t('admin.reports.orders.medianShip')" kind="hours" :value="report.figures.medianHoursToShip.current" :previous="report.figures.medianHoursToShip.previous" lower-is-better />
      <ReportFigure id="p90-ship" :label="t('admin.reports.orders.p90Ship')" kind="hours" :value="report.figures.p90HoursToShip.current" :previous="report.figures.p90HoursToShip.previous" lower-is-better />
      <ReportFigure
        id="oldest-unprocessed"
        :label="t('admin.reports.orders.oldest')"
        kind="count"
        :value="oldest ? 1 : null"
        :display="oldest ? age(oldest) : '—'"
        now
        :sub="oldest ? undefined : t('admin.reports.orders.noneWaiting')"
        :link="oldest && orders({ tab: 'all', state: 'paid', sort: 'oldest' }) ? { to: orders({ tab: 'all', state: 'paid', sort: 'oldest' })!, label: t('admin.reports.orders.openPaid') } : null"
      />
    </div>

    <ReportChartCard slot-name="orders-report-chart" :title="t('admin.reports.orders.chartTitle')" :chart="report.chart" :compare="compare" :bucket-size="report.bucketSize" :period="report.period" :labels="{ paidOrders: t('admin.reports.orders.paidOrders') }" />

    <div class="grid gap-4 xl:grid-cols-2">
      <ReportTable
        slot-name="orders-report-statuses"
        :title="t('admin.reports.orders.statuses.title')"
        :columns="[t('admin.reports.orders.statuses.state'), t('admin.reports.orders.statuses.count')]"
        :rows="report.now.statuses.map((row) => ({ key: row.state, to: row.count > 0 ? orders({ tab: 'all', state: row.state }) : null, cells: [t(`admin.orders.states.${camel(row.state)}`), num(row.count)] }))"
      />
      <ReportChartCard slot-name="orders-report-completion" :title="t('admin.reports.orders.completionChart')" :chart="report.completionChart" :compare="compare" :bucket-size="report.bucketSize" :period="report.period" :labels="{ completionRate: t('admin.reports.orders.completionRate') }" />
    </div>
  </div>
</template>
