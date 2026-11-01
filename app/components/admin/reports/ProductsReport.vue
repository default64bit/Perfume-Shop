<script setup lang="ts">
import ReportChartCard from "~/components/admin/reports/ReportChartCard.vue";
import ReportFigure from "~/components/admin/reports/ReportFigure.vue";
import ReportTable from "~/components/admin/reports/ReportTable.vue";
import { useReportView } from "~/composables/admin/useReportView";
import type { ProductsReport } from "~~/shared/schemas/admin-analytics";

// The Products report (admin-analytics spec "Report contents"): bottles sold, perfumes sold, the published count and the perfumes
// with no sales (both now), bottles sold per bucket, the top 10 perfumes, the most favorited, the no-sales list and the perfume
// counts. A perfume row links to its product page when the admin holds `view-products`.
const props = defineProps<{ report: ProductsReport; compare: boolean }>();
const { t, num, signedMoney, perfumeName, adminLink } = useReportView();
const productLink = (id: string) => adminLink("view-products", `/admin/products/${id}`);
const maxBottles = computed(() => Math.max(1, ...props.report.topPerfumes.map((row) => row.bottles)));
const maxFavorites = computed(() => Math.max(1, ...props.report.mostFavorited.map((row) => row.favorites)));
const named = (row: { nameFa: string | null; nameEn: string | null; archived?: boolean }) => (row.archived ? `${perfumeName(row)} (${t("admin.reports.products.archived")})` : perfumeName(row));
const counts = computed(() => props.report.now.counts);
</script>

<template>
  <div data-slot="products-report" class="flex min-w-0 flex-col gap-4">
    <div data-slot="report-figures" role="group" :aria-label="t('admin.reports.sales.figures')" class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <ReportFigure id="bottles-sold" :label="t('admin.reports.products.bottlesSold')" kind="count" :value="report.figures.bottlesSold.current" :previous="report.figures.bottlesSold.previous" />
      <ReportFigure id="perfumes-sold" :label="t('admin.reports.products.perfumesSold')" kind="count" :value="report.figures.perfumesSold.current" :previous="report.figures.perfumesSold.previous" />
      <ReportFigure id="published" :label="t('admin.reports.products.published')" kind="count" :value="counts.published" now :link="adminLink('view-products', '/admin/products') ? { to: adminLink('view-products', '/admin/products')!, label: t('admin.reports.products.openProducts') } : null" />
      <ReportFigure id="no-sales" :label="t('admin.reports.products.noSales')" kind="count" :value="report.now.noSales.total" now :sub="t('admin.reports.products.noSalesSub')" />
    </div>

    <ReportChartCard slot-name="products-report-chart" :title="t('admin.reports.products.chartTitle')" :chart="report.chart" :compare="compare" :bucket-size="report.bucketSize" :period="report.period" :labels="{ bottles: t('admin.reports.products.bottles') }" />

    <div class="grid gap-4 xl:grid-cols-2">
      <ReportTable
        slot-name="products-report-top"
        :title="t('admin.reports.products.top.title')"
        :columns="[t('admin.reports.products.perfume'), t('admin.reports.products.bottles'), t('admin.reports.products.netSales')]"
        :rows="report.topPerfumes.map((row) => ({ key: row.perfumeId, to: productLink(row.perfumeId), cells: [named(row), num(row.bottles), signedMoney(row.netSalesToman)], bar: row.bottles / maxBottles }))"
      />
      <ReportTable
        slot-name="products-report-favorites"
        :title="t('admin.reports.products.favorites.title')"
        :columns="[t('admin.reports.products.perfume'), t('admin.reports.products.favorites.count')]"
        :rows="report.mostFavorited.map((row) => ({ key: row.perfumeId, to: productLink(row.perfumeId), cells: [named(row), num(row.favorites)], bar: row.favorites / maxFavorites }))"
      />
    </div>

    <div class="grid gap-4 xl:grid-cols-2">
      <ReportTable
        slot-name="products-report-no-sales"
        :title="t('admin.reports.products.noSalesList.title')"
        :columns="[t('admin.reports.products.perfume'), t('admin.reports.products.noSalesList.availability')]"
        :rows="report.now.noSales.perfumes.map((row) => ({ key: row.perfumeId, to: productLink(row.perfumeId), cells: [perfumeName(row), row.unavailable ? t('admin.reports.products.unavailable') : '—'] }))"
        :footnote="report.now.noSales.total > report.now.noSales.perfumes.length ? t('admin.reports.products.noSalesList.more', { n: num(report.now.noSales.total - report.now.noSales.perfumes.length) }) : t('admin.reports.products.noSalesList.footnote')"
      />
      <ReportTable
        slot-name="products-report-counts"
        :title="t('admin.reports.products.counts.title')"
        :columns="[t('admin.reports.products.counts.status'), t('admin.reports.products.counts.count')]"
        :rows="[
          { key: 'published', cells: [t('admin.reports.products.counts.published'), num(counts.published)] },
          { key: 'draft', cells: [t('admin.reports.products.counts.draft'), num(counts.draft)] },
          { key: 'archived', cells: [t('admin.reports.products.counts.archived'), num(counts.archived)] },
          { key: 'unavailable', cells: [t('admin.reports.products.counts.unavailable'), num(counts.unavailable)] },
        ]"
      />
    </div>
  </div>
</template>
