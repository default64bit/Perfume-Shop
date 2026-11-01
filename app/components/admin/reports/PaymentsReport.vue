<script setup lang="ts">
import ReportChartCard from "~/components/admin/reports/ReportChartCard.vue";
import ReportFigure from "~/components/admin/reports/ReportFigure.vue";
import ReportTable from "~/components/admin/reports/ReportTable.vue";
import { useReportView } from "~/composables/admin/useReportView";
import type { PaymentsReport } from "~~/shared/schemas/admin-analytics";

// The Payments report (admin-analytics spec "Report contents"): gateway success of orders and of wallet top-ups (a rate with
// nothing measured is "—" and "No payments yet", never 0%), payments needing review now (linking to Payment reconciliation) and
// manual returns with their Toman; the success rate per bucket as a line; the failure codes and the success split.
const props = defineProps<{ report: PaymentsReport; compare: boolean }>();
const { t, num, signedMoney, percent, adminLink, age } = useReportView();
const reconciliation = computed(() => adminLink("view-payment-reconciliation", "/admin/payment-reconciliation"));
const review = computed(() => props.report.now.needsReview);
const returns = computed(() => props.report.figures.manualReturns);
const split = computed(() => props.report.split);
</script>

<template>
  <div data-slot="payments-report" class="flex min-w-0 flex-col gap-4">
    <div data-slot="report-figures" role="group" :aria-label="t('admin.reports.sales.figures')" class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <ReportFigure id="gateway-orders" :label="t('admin.reports.payments.gatewayOrders')" kind="percent" :value="report.figures.gatewayOrders.current" :previous="report.figures.gatewayOrders.previous" :empty-text="t('admin.dashboard.paymentHealth.noPayments')" />
      <ReportFigure id="gateway-topups" :label="t('admin.reports.payments.gatewayTopups')" kind="percent" :value="report.figures.gatewayTopups.current" :previous="report.figures.gatewayTopups.previous" :empty-text="t('admin.dashboard.paymentHealth.noPayments')" />
      <ReportFigure
        id="needs-review"
        :label="t('admin.reports.payments.needsReview')"
        kind="count"
        :value="review.count"
        now
        :sub="review.oldestAt ? t('admin.reports.payments.oldest', { age: age(review.oldestAt) }) : undefined"
        :link="reconciliation ? { to: reconciliation, label: t('admin.reports.payments.openReconciliation') } : null"
      />
      <ReportFigure id="manual-returns" :label="t('admin.reports.payments.manualReturns')" kind="count" :value="returns.count.current" :previous="returns.count.previous" lower-is-better :sub="t('admin.reports.payments.returned', { amount: signedMoney(returns.toman.current ?? 0) })" />
    </div>

    <ReportChartCard slot-name="payments-report-chart" :title="t('admin.reports.payments.chartTitle')" :chart="report.chart" :compare="compare" :bucket-size="report.bucketSize" :period="report.period" :labels="{ gatewaySuccess: t('admin.reports.payments.chartTitle') }" />

    <div class="grid gap-4 xl:grid-cols-2">
      <ReportTable
        slot-name="payments-report-failures"
        :title="t('admin.reports.payments.failure.title')"
        :columns="[t('admin.reports.payments.failure.code'), t('admin.reports.payments.failure.attempts')]"
        :rows="report.failureCodes.map((row) => ({ key: row.code ?? 'none', cells: [row.code ?? t('admin.reports.payments.failure.noCode'), num(row.count)] }))"
      />
      <ReportTable
        slot-name="payments-report-split"
        :title="t('admin.reports.payments.split.title')"
        :columns="[t('admin.reports.payments.split.kind'), t('admin.reports.payments.split.succeeded'), t('admin.reports.payments.split.finished'), t('admin.reports.payments.split.rate')]"
        :rows="[
          { key: 'orders', cells: [t('admin.reports.payments.split.orders'), num(split.orders.succeeded), num(split.orders.finished), percent(report.figures.gatewayOrders.current)] },
          { key: 'topups', cells: [t('admin.reports.payments.split.topups'), num(split.topups.succeeded), num(split.topups.finished), percent(report.figures.gatewayTopups.current)] },
        ]"
        :footnote="t('admin.reports.payments.split.footnote')"
      />
    </div>
  </div>
</template>
