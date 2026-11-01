<script setup lang="ts">
import ReportChartCard from "~/components/admin/reports/ReportChartCard.vue";
import ReportFigure from "~/components/admin/reports/ReportFigure.vue";
import ReportTable from "~/components/admin/reports/ReportTable.vue";
import { useReportView } from "~/composables/admin/useReportView";
import type { DiscountsReport } from "~~/shared/schemas/admin-analytics";

// The Discounts & promotions report (admin-analytics spec "Report contents"): discount given, its share of the merchandise
// sold, orders with a code and promotion savings, every one dated by the order paid; discount given per bucket; per code and per
// promotion, each row linking to its code or promotion on the Discounts page (the report needs `manage-discounts`).
const props = defineProps<{ report: DiscountsReport; compare: boolean }>();
const { t, num, signedMoney, adminLink, lang } = useReportView();
const codeLink = (code: string) => adminLink("manage-discounts", "/admin/discounts", { q: code });
const promotionLink = (title: string) => adminLink("manage-discounts", "/admin/discounts", { tab: "promotions", q: title });
const title = (row: { titleFa: string; titleEn: string }) => (lang.value === "fa" ? row.titleFa : row.titleEn);
const figures = computed(() => props.report.figures);
</script>

<template>
  <div data-slot="discounts-report" class="flex min-w-0 flex-col gap-4">
    <div data-slot="report-figures" role="group" :aria-label="t('admin.reports.sales.figures')" class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <ReportFigure id="discount-given" :label="t('admin.reports.discounts.given')" kind="money" :value="figures.discountGiven.current" :previous="figures.discountGiven.previous" lower-is-better />
      <ReportFigure id="cost-share" :label="t('admin.reports.discounts.costShare')" kind="percent" :value="figures.costShare.current" :previous="figures.costShare.previous" lower-is-better :empty-text="t('admin.reports.orders.noOrders')" />
      <ReportFigure id="orders-with-code" :label="t('admin.reports.discounts.withCode')" kind="percent" :value="figures.ordersWithCode.current" :previous="figures.ordersWithCode.previous" :empty-text="t('admin.reports.orders.noOrders')" />
      <ReportFigure id="promotion-savings" :label="t('admin.reports.discounts.promotionSavings')" kind="money" :value="figures.promotionSavings.current" :previous="figures.promotionSavings.previous" lower-is-better />
    </div>

    <ReportChartCard slot-name="discounts-report-chart" :title="t('admin.reports.discounts.chartTitle')" :chart="report.chart" :compare="compare" :bucket-size="report.bucketSize" :period="report.period" :labels="{ discountGiven: t('admin.reports.discounts.given') }" />

    <ReportTable
      slot-name="discounts-report-codes"
      :title="t('admin.reports.discounts.codes.title')"
      :columns="[t('admin.reports.discounts.codes.code'), t('admin.reports.discounts.codes.redemptions'), t('admin.reports.discounts.codes.sales'), t('admin.reports.discounts.codes.discount')]"
      :rows="report.codes.map((row) => ({ key: row.code, to: codeLink(row.code), cells: [row.code, num(row.redemptions), signedMoney(row.salesToman), signedMoney(row.discountToman)] }))"
    />
    <ReportTable
      slot-name="discounts-report-promotions"
      :title="t('admin.reports.discounts.promotions.title')"
      :columns="[t('admin.reports.discounts.promotions.promotion'), t('admin.reports.discounts.promotions.bottles'), t('admin.reports.discounts.promotions.revenue'), t('admin.reports.discounts.promotions.savings')]"
      :rows="report.promotions.map((row) => ({ key: row.promotionId, to: promotionLink(title(row)), cells: [title(row), num(row.bottles), signedMoney(row.revenueToman), signedMoney(row.savingsToman)] }))"
    />
  </div>
</template>
