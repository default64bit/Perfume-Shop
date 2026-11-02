<script setup lang="ts">
import ReportChartCard from "~/components/admin/reports/ReportChartCard.vue";
import ReportFigure from "~/components/admin/reports/ReportFigure.vue";
import ReportTable from "~/components/admin/reports/ReportTable.vue";
import { useReportView } from "~/composables/admin/useReportView";
import { buildOrderListUrlQuery } from "~~/shared/utils/order-list-url";
import type { CancellationsReport } from "~~/shared/schemas/admin-analytics";

// The Cancellations & refunds report (admin-analytics spec "Report contents"): requests (linking to the Cancellation requests
// page), the cancelled-after-payment rate, refunds pending now (Toman, with those waiting for bank details, linking to Orders
// in Needs action filtered to Refund pending) and refunds completed; requests per bucket; requests by reason, refunds completed
// by method and refunds pending.
const props = defineProps<{ report: CancellationsReport; compare: boolean }>();
const { t, num, signedMoney, adminLink, cancellationReason } = useReportView();
const requests = computed(() => adminLink("review-cancellation-requests", "/admin/cancellation-requests"));
const pendingRefunds = computed(() => adminLink("view-orders", "/admin/orders", buildOrderListUrlQuery({ tab: "needs-action", flag: "refund-pending", page: 1 })));
const pending = computed(() => props.report.now.refundsPending);
const completed = computed(() => props.report.figures.refundsCompleted);
const maxReason = computed(() => Math.max(1, ...props.report.byReason.map((row) => row.count)));
const methodName = (method: string) => t(`admin.reports.cancellations.byMethod.${method === "wallet" ? "wallet" : "bank"}`);
const totalMethodCount = computed(() => props.report.completedByMethod.reduce((sum, row) => sum + row.count, 0));
</script>

<template>
  <div data-slot="cancellations-report" class="flex min-w-0 flex-col gap-4">
    <div data-slot="report-figures" role="group" :aria-label="t('admin.reports.sales.figures')" class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <ReportFigure id="requests" :label="t('admin.reports.cancellations.requests')" kind="count" :value="report.figures.requests.current" :previous="report.figures.requests.previous" lower-is-better :link="requests ? { to: requests, label: t('admin.reports.cancellations.openRequests') } : null" />
      <ReportFigure id="after-payment-rate" :label="t('admin.reports.cancellations.afterPaymentRate')" kind="percent" :value="report.figures.cancelledAfterPaymentRate.current" :previous="report.figures.cancelledAfterPaymentRate.previous" lower-is-better :empty-text="t('admin.reports.orders.noOrders')" />
      <ReportFigure
        id="refunds-pending"
        :label="t('admin.reports.cancellations.refundsPending')"
        kind="money"
        :value="pending.toman"
        now
        :sub="t('admin.reports.cancellations.pendingSub', { n: num(pending.count), waiting: num(pending.waitingForBankDetails) })"
        :link="pendingRefunds ? { to: pendingRefunds, label: t('admin.reports.cancellations.openPending') } : null"
      />
      <ReportFigure id="refunds-completed" :label="t('admin.reports.cancellations.refundsCompleted')" kind="money" :value="completed.toman.current" :previous="completed.toman.previous" :sub="t('admin.reports.cancellations.refundsCount', { n: num(completed.count.current ?? 0) })" />
    </div>

    <ReportChartCard slot-name="cancellations-report-chart" :title="t('admin.reports.cancellations.chartTitle')" :chart="report.chart" :compare="compare" :bucket-size="report.bucketSize" :period="report.period" :labels="{ requests: t('admin.reports.cancellations.requests') }" />

    <div class="grid gap-4 xl:grid-cols-2">
      <ReportTable
        slot-name="cancellations-report-reasons"
        :title="t('admin.reports.cancellations.byReason.title')"
        :columns="[t('admin.reports.cancellations.byReason.reason'), t('admin.reports.cancellations.byReason.requests')]"
        :rows="report.byReason.map((row) => ({ key: row.reason, cells: [cancellationReason(row.reason), num(row.count)], bar: row.count / maxReason }))"
      />
      <ReportTable
        slot-name="cancellations-report-methods"
        :title="t('admin.reports.cancellations.byMethod.title')"
        :columns="[t('admin.reports.cancellations.byMethod.method'), t('admin.reports.cancellations.byMethod.refunds'), t('admin.reports.cancellations.byMethod.amount')]"
        :rows="report.completedByMethod.map((row) => ({ key: row.method, cells: [methodName(row.method), num(row.count), signedMoney(row.toman)], bar: totalMethodCount ? row.count / totalMethodCount : 0 }))"
      />
    </div>

    <ReportTable
      slot-name="cancellations-report-pending"
      :title="t('admin.reports.cancellations.pending.title')"
      :columns="[t('admin.reports.cancellations.pending.group'), t('admin.reports.cancellations.pending.refunds'), t('admin.reports.cancellations.byMethod.amount')]"
      :rows="[
        { key: 'pending', to: pendingRefunds, cells: [t('admin.reports.cancellations.refundsPending'), num(pending.count), signedMoney(pending.toman)] },
        { key: 'waiting', to: null, cells: [t('admin.reports.cancellations.pending.waiting'), num(pending.waitingForBankDetails), '—'] },
      ]"
    />
  </div>
</template>
