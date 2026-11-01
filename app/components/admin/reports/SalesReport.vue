<script setup lang="ts">
import { IconChartBar, IconTable } from "@tabler/icons-vue";
import { useIntersectionObserver } from "@vueuse/core";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAdminCan } from "~/composables/admin/useAdminCan";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import SalesSummaryFigure from "~/components/admin/dashboard/SalesSummaryFigure.vue";
import type { SalesReport } from "~~/shared/schemas/admin-analytics";
import { provinceName } from "~~/shared/utils/provinces";
import { bucketPeriod } from "~~/shared/utils/chart-format";
import { formatDate } from "~~/shared/utils/format-date";
import { buildOrderListUrlQuery } from "~~/shared/utils/order-list-url";

// The Sales report (admin-analytics spec "Report contents"): four headline figures with their change (always shown,
// whatever the Compare switch says), the Net sales chart with the previous period, and the breakdowns: from paid to net
// sales (with the Reversals line linking to cancelled orders), sales by bottle size, by brand (with its footnote) and by
// province (a table that ends with the provinces with no sales). Wide tables scroll sideways inside their card.
const props = defineProps<{ report: SalesReport; compare: boolean }>();
const AsyncChart = defineAsyncComponent(() => import("~/components/admin/charts/SalesReportChart.vue"));
const { t, money, num, locale, localePath, digits } = useAdminOrderFormat();
const can = useAdminCan();
const lang = computed<"fa" | "en">(() => (locale.value === "en" ? "en" : "fa"));
const minus = (text: string) => text.replace(/^-/, "−");

// The chart chunk is requested once the block scrolls into view after hydration.
const host = ref<HTMLElement | null>(null);
const seen = ref(false);
const { stop } = useIntersectionObserver(host, ([entry]) => {
  if (entry?.isIntersecting) {
    seen.value = true;
    stop();
  }
});
const showTable = ref(false);
const allZero = computed(() => props.report.buckets.every((bucket) => bucket.netSales === 0 && bucket.paidOrders === 0));
const day = (iso: string) => formatDate(new Date(`${iso}T12:00:00Z`), digits.value);
const summary = computed(() =>
  allZero.value
    ? t("admin.reports.sales.summaryEmpty", { from: day(props.report.period.from), to: day(props.report.period.to) })
    : t("admin.reports.sales.summary", { size: t(`admin.reports.sales.bucketSize.${props.report.bucketSize}`), from: day(props.report.period.from), to: day(props.report.period.to), total: minus(money(props.report.figures.netSales.current)) }),
);

// Reversals link to Orders in state Cancelled (the admin holds view-orders, which this report needs).
const cancelledOrders = computed(() => (can("view-orders") ? { path: localePath("/admin/orders"), query: buildOrderListUrlQuery({ tab: "all", state: "cancelled", page: 1 }) } : null));
const empty = computed(() => props.report.figures.paidOrders.current === 0 && props.report.figures.reversedOrders.current === 0);
const flowRows = computed(() => [
  { key: "paid", sign: "", ...props.report.split.paid },
  { key: "reversals", sign: "−", ...props.report.split.reversals },
  { key: "net", sign: "", ...props.report.split.net },
]);
const brandName = (brand: SalesReport["brands"][number]) => (lang.value === "fa" && brand.nameFa ? brand.nameFa : brand.nameEn);
const showNoSales = ref(false);
const maxSize = computed(() => Math.max(1, ...props.report.sizes.map((row) => Math.abs(row.netSales))));
const maxBrand = computed(() => Math.max(1, ...props.report.brands.map((row) => Math.abs(row.netSales))));
</script>

<template>
  <div data-slot="sales-report" class="flex min-w-0 flex-col gap-4">
    <div data-slot="sales-report-figures" role="group" :aria-label="t('admin.reports.sales.figures')" class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Card class="p-4"><dl class="m-0"><SalesSummaryFigure :label="t('admin.reports.sales.netSales')" kind="money" :value="report.figures.netSales.current" :previous="report.figures.netSales.previous" /></dl></Card>
      <Card class="p-4"><dl class="m-0"><SalesSummaryFigure :label="t('admin.reports.sales.paidOrders')" kind="count" :value="report.figures.paidOrders.current" :previous="report.figures.paidOrders.previous" /></dl></Card>
      <Card class="p-4"><dl class="m-0"><SalesSummaryFigure :label="t('admin.reports.sales.averageOrderValue')" kind="money" :value="report.figures.averageOrderValue.current" :previous="report.figures.averageOrderValue.previous" /></dl></Card>
      <Card class="p-4">
        <dl class="m-0"><SalesSummaryFigure :label="t('admin.reports.sales.reversedOrders')" kind="count" :value="report.figures.reversedOrders.current" :previous="report.figures.reversedOrders.previous" :lower-is-better="true" /></dl>
        <NuxtLink v-if="cancelledOrders && report.figures.reversedOrders.current > 0" :to="cancelledOrders" data-slot="sales-report-reversed-link" class="text-muted-foreground hover:text-foreground mt-1 text-xs underline-offset-4 hover:underline">{{ t("admin.reports.sales.flow.reversalsLink", { amount: num(report.figures.reversedOrders.current) }) }}</NuxtLink>
      </Card>
    </div>

    <Card data-slot="sales-report-chart-card">
      <CardHeader class="flex flex-row items-center justify-between gap-2">
        <CardTitle class="text-base">{{ t("admin.reports.sales.chartTitle") }}</CardTitle>
        <Button type="button" variant="outline" size="sm" data-slot="sales-report-view-toggle" :aria-pressed="showTable" @click="showTable = !showTable">
          <component :is="showTable ? IconChartBar : IconTable" class="size-4" aria-hidden="true" />
          {{ showTable ? t("admin.reports.sales.viewAsChart") : t("admin.reports.sales.viewAsTable") }}
        </Button>
      </CardHeader>
      <CardContent>
        <div ref="host" class="flex flex-col gap-2">
          <div v-if="showTable" class="overflow-x-auto">
            <table data-slot="sales-report-table" class="w-full min-w-96 text-sm">
              <caption class="sr-only">{{ summary }}</caption>
              <thead>
                <tr class="text-muted-foreground text-xs">
                  <th scope="col" class="py-1 text-start font-medium">{{ t("admin.reports.sales.period") }}</th>
                  <th scope="col" class="py-1 text-end font-medium">{{ t("admin.reports.sales.netSales") }}</th>
                  <th scope="col" class="py-1 text-end font-medium">{{ t("admin.reports.sales.paidOrders") }}</th>
                  <th v-if="compare" scope="col" class="py-1 text-end font-medium">{{ t("admin.reports.sales.chartPrevious") }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(bucket, index) in report.buckets" :key="bucket.from" data-slot="sales-report-row" class="border-t">
                  <th scope="row" class="py-1 text-start font-normal">{{ bucketPeriod(bucket, lang) }}<span v-if="bucket.partial" class="text-muted-foreground"> ({{ t("admin.reports.sales.soFar") }})</span></th>
                  <td class="py-1 text-end tabular-nums" dir="auto">{{ minus(money(bucket.netSales)) }}</td>
                  <td class="py-1 text-end tabular-nums">{{ num(bucket.paidOrders) }}</td>
                  <td v-if="compare" class="py-1 text-end tabular-nums" dir="auto">{{ report.previousBuckets[index] ? minus(money(report.previousBuckets[index]!.netSales)) : "—" }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <template v-else>
            <p v-if="allZero" data-slot="sales-report-empty" class="text-muted-foreground m-0 text-sm">{{ t("admin.reports.sales.noData") }}</p>
            <div v-if="!seen" class="bg-muted/40 h-64 w-full rounded-md sm:h-72" />
            <AsyncChart v-else :report="report" :compare="compare" :summary="summary" />
          </template>
        </div>
      </CardContent>
    </Card>

    <Card data-slot="sales-report-flow">
      <CardHeader><CardTitle class="text-base">{{ t("admin.reports.sales.flow.title") }}</CardTitle></CardHeader>
      <CardContent class="overflow-x-auto">
        <table class="w-full min-w-96 text-sm">
          <thead>
            <tr class="text-muted-foreground text-xs">
              <th scope="col" class="py-1 text-start font-medium">{{ t("admin.reports.sales.flow.step") }}</th>
              <th scope="col" class="py-1 text-end font-medium">{{ t("admin.reports.sales.flow.merchandise") }}</th>
              <th scope="col" class="py-1 text-end font-medium">{{ t("admin.reports.sales.flow.delivery") }}</th>
              <th scope="col" class="py-1 text-end font-medium">{{ t("admin.reports.sales.flow.giftWrap") }}</th>
              <th scope="col" class="py-1 text-end font-medium">{{ t("admin.reports.sales.flow.total") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in flowRows" :key="row.key" :data-flow="row.key" class="border-t" :class="row.key === 'net' && 'font-semibold'">
              <th scope="row" class="py-1 text-start font-normal">
                <NuxtLink v-if="row.key === 'reversals' && cancelledOrders" :to="cancelledOrders" data-slot="sales-report-reversals-link" class="underline-offset-4 hover:underline">{{ t("admin.reports.sales.flow.reversals") }}</NuxtLink>
                <template v-else>{{ t(`admin.reports.sales.flow.${row.key}`) }}</template>
              </th>
              <td class="py-1 text-end tabular-nums" dir="auto">{{ row.sign }}{{ minus(money(row.merchandise)) }}</td>
              <td class="py-1 text-end tabular-nums" dir="auto">{{ row.sign }}{{ minus(money(row.delivery)) }}</td>
              <td class="py-1 text-end tabular-nums" dir="auto">{{ row.sign }}{{ minus(money(row.giftWrap)) }}</td>
              <td class="py-1 text-end tabular-nums" dir="auto">{{ row.sign }}{{ minus(money(row.total)) }}</td>
            </tr>
          </tbody>
        </table>
      </CardContent>
    </Card>

    <div class="grid gap-4 xl:grid-cols-2">
      <Card data-slot="sales-report-sizes">
        <CardHeader><CardTitle class="text-base">{{ t("admin.reports.sales.bySize.title") }}</CardTitle></CardHeader>
        <CardContent class="overflow-x-auto">
          <p v-if="report.sizes.length === 0" data-slot="sales-report-nothing" class="text-muted-foreground m-0 text-sm">{{ t("admin.reports.sales.nothing") }}</p>
          <table v-else class="w-full min-w-72 text-sm">
            <thead>
              <tr class="text-muted-foreground text-xs">
                <th scope="col" class="py-1 text-start font-medium">{{ t("admin.reports.sales.bySize.size") }}</th>
                <th scope="col" class="py-1 text-end font-medium">{{ t("admin.reports.sales.bySize.netSales") }}</th>
                <th scope="col" class="py-1 text-end font-medium">{{ t("admin.reports.sales.bySize.bottles") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in report.sizes" :key="row.sizeMl" data-slot="sales-report-size" class="border-t">
                <th scope="row" class="py-1 text-start font-normal">{{ t("admin.reports.sales.bySize.sizeMl", { ml: num(row.sizeMl) }) }}</th>
                <td class="py-1 text-end tabular-nums" dir="auto">
                  {{ minus(money(row.netSales)) }}
                  <span class="bg-primary/60 ms-2 inline-block h-1.5 rounded-full align-middle" :style="{ width: `${Math.round((Math.abs(row.netSales) / maxSize) * 48)}px` }" aria-hidden="true" />
                </td>
                <td class="py-1 text-end tabular-nums">{{ num(row.bottles) }}</td>
              </tr>
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card data-slot="sales-report-brands">
        <CardHeader><CardTitle class="text-base">{{ t("admin.reports.sales.byBrand.title") }}</CardTitle></CardHeader>
        <CardContent class="flex flex-col gap-2 overflow-x-auto">
          <p v-if="report.brands.length === 0" data-slot="sales-report-nothing" class="text-muted-foreground m-0 text-sm">{{ t("admin.reports.sales.nothing") }}</p>
          <table v-else class="w-full min-w-72 text-sm">
            <thead>
              <tr class="text-muted-foreground text-xs">
                <th scope="col" class="py-1 text-start font-medium">{{ t("admin.reports.sales.byBrand.brand") }}</th>
                <th scope="col" class="py-1 text-end font-medium">{{ t("admin.reports.sales.byBrand.netSales") }}</th>
                <th scope="col" class="py-1 text-end font-medium">{{ t("admin.reports.sales.byBrand.bottles") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in report.brands" :key="row.brandId" data-slot="sales-report-brand" class="border-t">
                <th scope="row" class="py-1 text-start font-normal">{{ brandName(row) }}</th>
                <td class="py-1 text-end tabular-nums" dir="auto">
                  {{ minus(money(row.netSales)) }}
                  <span class="bg-primary/60 ms-2 inline-block h-1.5 rounded-full align-middle" :style="{ width: `${Math.round((Math.abs(row.netSales) / maxBrand) * 48)}px` }" aria-hidden="true" />
                </td>
                <td class="py-1 text-end tabular-nums">{{ num(row.bottles) }}</td>
              </tr>
            </tbody>
          </table>
          <p data-slot="sales-report-brand-footnote" class="text-muted-foreground m-0 text-xs">{{ t("admin.reports.sales.byBrand.footnote") }}</p>
        </CardContent>
      </Card>
    </div>

    <Card data-slot="sales-report-provinces">
      <CardHeader><CardTitle class="text-base">{{ t("admin.reports.sales.byProvince.title") }}</CardTitle></CardHeader>
      <CardContent class="flex flex-col gap-2 overflow-x-auto">
        <table class="w-full min-w-72 text-sm">
          <thead>
            <tr class="text-muted-foreground text-xs">
              <th scope="col" class="py-1 text-start font-medium">{{ t("admin.reports.sales.byProvince.province") }}</th>
              <th scope="col" class="py-1 text-end font-medium">{{ t("admin.reports.sales.byProvince.netSales") }}</th>
              <th scope="col" class="py-1 text-end font-medium">{{ t("admin.reports.sales.byProvince.paidOrders") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in report.provinces.sold" :key="row.key" data-slot="sales-report-province" class="border-t">
              <th scope="row" class="py-1 text-start font-normal">{{ provinceName(row.key, lang) }}</th>
              <td class="py-1 text-end tabular-nums" dir="auto">{{ minus(money(row.netSales)) }}</td>
              <td class="py-1 text-end tabular-nums">{{ num(row.paidOrders) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="report.provinces.sold.length === 0 && empty" data-slot="sales-report-nothing" class="text-muted-foreground m-0 text-sm">{{ t("admin.reports.sales.nothing") }}</p>
        <div v-if="report.provinces.noSales.length > 0" data-slot="sales-report-no-sales">
          <Button type="button" variant="link" class="h-auto p-0 text-sm" :aria-expanded="showNoSales" @click="showNoSales = !showNoSales">
            {{ report.provinces.noSales.length === 1 ? t("admin.reports.sales.byProvince.noSalesOne") : t("admin.reports.sales.byProvince.noSales", { n: num(report.provinces.noSales.length) }) }}
          </Button>
          <ul v-if="showNoSales" class="text-muted-foreground m-0 mt-1 flex list-none flex-wrap gap-x-3 gap-y-1 p-0 text-xs">
            <li v-for="key in report.provinces.noSales" :key="key">{{ provinceName(key, lang) }}</li>
          </ul>
        </div>
      </CardContent>
    </Card>
  </div>
</template>
