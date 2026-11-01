<script setup lang="ts">
import ReportChartCard from "~/components/admin/reports/ReportChartCard.vue";
import ReportFigure from "~/components/admin/reports/ReportFigure.vue";
import ReportTable from "~/components/admin/reports/ReportTable.vue";
import { useReportView } from "~/composables/admin/useReportView";
import type { CustomersReport } from "~~/shared/schemas/admin-analytics";

// The Customers report (admin-analytics spec "Report contents"): new accounts (linking to Users), new customers, the
// returning-customer rate and all accounts now; new accounts per bucket; accounts now (all, disabled, admins) and new customers
// per bucket. The report needs `view-users`, so its Users links always show.
const props = defineProps<{ report: CustomersReport; compare: boolean }>();
const { t, num, adminLink } = useReportView();
const users = (query: Record<string, string> = {}) => adminLink("view-users", "/admin/users", query);
const accounts = computed(() => props.report.now.accounts);
</script>

<template>
  <div data-slot="customers-report" class="flex min-w-0 flex-col gap-4">
    <div data-slot="report-figures" role="group" :aria-label="t('admin.reports.sales.figures')" class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <ReportFigure id="new-accounts" :label="t('admin.reports.customers.newAccounts')" kind="count" :value="report.figures.newAccounts.current" :previous="report.figures.newAccounts.previous" :link="users() ? { to: users()!, label: t('admin.reports.customers.openUsers') } : null" />
      <ReportFigure id="new-customers" :label="t('admin.reports.customers.newCustomers')" kind="count" :value="report.figures.newCustomers.current" :previous="report.figures.newCustomers.previous" />
      <ReportFigure id="returning-rate" :label="t('admin.reports.customers.returningRate')" kind="percent" :value="report.figures.returningRate.current" :previous="report.figures.returningRate.previous" :empty-text="t('admin.reports.customers.noBuyers')" />
      <ReportFigure id="all-accounts" :label="t('admin.reports.customers.allAccounts')" kind="count" :value="accounts.all" now />
    </div>

    <ReportChartCard slot-name="customers-report-chart" :title="t('admin.reports.customers.chartTitle')" :chart="report.chart" :compare="compare" :bucket-size="report.bucketSize" :period="report.period" :labels="{ newAccounts: t('admin.reports.customers.newAccounts') }" />

    <div class="grid gap-4 xl:grid-cols-2">
      <ReportTable
        slot-name="customers-report-accounts"
        :title="t('admin.reports.customers.accounts.title')"
        :columns="[t('admin.reports.customers.accounts.group'), t('admin.reports.customers.accounts.count')]"
        :rows="[
          { key: 'all', to: users(), cells: [t('admin.reports.customers.allAccounts'), num(accounts.all)] },
          { key: 'disabled', to: users({ status: 'disabled' }), cells: [t('admin.reports.customers.accounts.disabled'), num(accounts.disabled)] },
          { key: 'admins', to: users({ type: 'admin' }), cells: [t('admin.reports.customers.accounts.admins'), num(accounts.admins)] },
        ]"
      />
      <ReportChartCard slot-name="customers-report-new-customers" :title="t('admin.reports.customers.newCustomersChart')" :chart="report.newCustomersChart" :compare="compare" :bucket-size="report.bucketSize" :period="report.period" :labels="{ newCustomers: t('admin.reports.customers.newCustomers') }" />
    </div>
  </div>
</template>
