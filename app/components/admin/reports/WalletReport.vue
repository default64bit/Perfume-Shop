<script setup lang="ts">
import ReportChartCard from "~/components/admin/reports/ReportChartCard.vue";
import ReportFigure from "~/components/admin/reports/ReportFigure.vue";
import ReportTable from "~/components/admin/reports/ReportTable.vue";
import { useReportView } from "~/composables/admin/useReportView";
import type { WalletReport } from "~~/shared/schemas/admin-analytics";

// The Wallet report (admin-analytics spec "Report contents"): money owed (now, linking to Wallets) and its held part (now),
// top-ups and spent on orders; top-ups and spent per bucket as two bar series; the flows, never added together.
const props = defineProps<{ report: WalletReport; compare: boolean }>();
const { t, signedMoney, adminLink } = useReportView();
const wallets = computed(() => adminLink("view-wallets", "/admin/wallets"));
const flow = (key: "topUps" | "spent" | "refundsToWallet" | "adminCredits" | "adminDebits", label: string) => ({
  key,
  cells: [label, signedMoney(props.report.flows[key].current ?? 0), signedMoney(props.report.flows[key].previous ?? 0)],
});
</script>

<template>
  <div data-slot="wallet-report" class="flex min-w-0 flex-col gap-4">
    <div data-slot="report-figures" role="group" :aria-label="t('admin.reports.sales.figures')" class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <ReportFigure id="owed" :label="t('admin.reports.wallet.owed')" kind="money" :value="report.now.owedToman" now :link="wallets ? { to: wallets, label: t('admin.reports.wallet.openWallets') } : null" />
      <ReportFigure id="held" :label="t('admin.reports.wallet.held')" kind="money" :value="report.now.heldToman" now />
      <ReportFigure id="top-ups" :label="t('admin.reports.wallet.topUps')" kind="money" :value="report.figures.topUps.current" :previous="report.figures.topUps.previous" />
      <ReportFigure id="spent" :label="t('admin.reports.wallet.spent')" kind="money" :value="report.figures.spent.current" :previous="report.figures.spent.previous" />
    </div>

    <ReportChartCard slot-name="wallet-report-chart" :title="t('admin.reports.wallet.chartTitle')" :chart="report.chart" :compare="compare" :bucket-size="report.bucketSize" :period="report.period" :labels="{ topUps: t('admin.reports.wallet.topUps'), spent: t('admin.reports.wallet.spent') }" />

    <ReportTable
      slot-name="wallet-report-flows"
      :title="t('admin.reports.wallet.flows.title')"
      :columns="[t('admin.reports.wallet.flows.flow'), t('admin.reports.wallet.flows.thisPeriod'), t('admin.reports.wallet.flows.previous')]"
      :rows="[
        flow('topUps', t('admin.reports.wallet.topUps')),
        flow('spent', t('admin.reports.wallet.spent')),
        flow('refundsToWallet', t('admin.reports.wallet.flows.refunds')),
        flow('adminCredits', t('admin.reports.wallet.flows.credits')),
        flow('adminDebits', t('admin.reports.wallet.flows.debits')),
      ]"
      :footnote="t('admin.reports.wallet.flows.footnote')"
    />
  </div>
</template>
