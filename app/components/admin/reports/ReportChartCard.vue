<script setup lang="ts">
import { IconChartBar, IconTable } from "@tabler/icons-vue";
import { useIntersectionObserver } from "@vueuse/core";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import type { ReportChart } from "~~/shared/schemas/admin-analytics";
import type { BucketSize } from "~~/shared/utils/chart-buckets";
import { bucketPeriod } from "~~/shared/utils/chart-format";
import { formatDate } from "~~/shared/utils/format-date";

// The main chart of a report in a card (`.specs/admin-analytics/spec.md` "Reports page layout"): the chart with the previous
// period (when Compare is on), the hatched unfinished bucket and "View as table", which is the accessible equivalent. The chart
// chunk is requested once the card scrolls into view after hydration. A chart with nothing in it says so and stays flat.
const props = defineProps<{
  title: string;
  slotName: string;
  chart: ReportChart;
  compare: boolean;
  bucketSize: BucketSize;
  period: { from: string; to: string };
  /** The i18n key of each series name under `admin.reports.series`. */
  labels: Record<string, string>;
}>();
const AsyncChart = defineAsyncComponent(() => import("~/components/admin/charts/ReportTrendChart.vue"));
const { t, money, num, decimal, locale, digits } = useAdminOrderFormat();
const lang = computed<"fa" | "en">(() => (locale.value === "en" ? "en" : "fa"));

const host = ref<HTMLElement | null>(null);
const seen = ref(false);
const { stop } = useIntersectionObserver(host, ([entry]) => {
  if (entry?.isIntersecting) {
    seen.value = true;
    stop();
  }
});
const showTable = ref(false);
const minus = (text: string) => text.replace(/^-/, "−");
const allZero = computed(() => props.chart.series.every((series) => series.values.every((value) => !value)));
const format = (value: number | null, kind: "money" | "count" | "percent") => (value === null ? "—" : kind === "money" ? minus(money(value)) : kind === "percent" ? t("admin.reports.percent", { n: decimal(value) }) : num(value));
const day = (iso: string) => formatDate(new Date(`${iso}T12:00:00Z`), digits.value);
const summary = computed(() =>
  allZero.value
    ? t("admin.reports.chartSummaryEmpty", { title: props.title, from: day(props.period.from), to: day(props.period.to) })
    : t("admin.reports.chartSummary", { title: props.title, size: t(`admin.reports.sales.bucketSize.${props.bucketSize}`), from: day(props.period.from), to: day(props.period.to) }),
);
const seriesName = (key: string) => props.labels[key] ?? key;
</script>

<template>
  <Card :data-slot="slotName" class="min-w-0">
    <CardHeader class="flex flex-row items-center justify-between gap-2">
      <CardTitle class="text-base">{{ title }}</CardTitle>
      <Button type="button" variant="outline" size="sm" data-slot="report-view-toggle" :aria-pressed="showTable" @click="showTable = !showTable">
        <component :is="showTable ? IconChartBar : IconTable" class="size-4" aria-hidden="true" />
        {{ showTable ? t("admin.reports.sales.viewAsChart") : t("admin.reports.sales.viewAsTable") }}
      </Button>
    </CardHeader>
    <CardContent>
      <div ref="host" class="flex flex-col gap-2">
        <div v-if="showTable" class="overflow-x-auto">
          <table data-slot="report-chart-table" class="w-full min-w-96 text-sm">
            <caption class="sr-only">{{ summary }}</caption>
            <thead>
              <tr class="text-muted-foreground text-xs">
                <th scope="col" class="py-1 text-start font-medium">{{ t("admin.reports.sales.period") }}</th>
                <template v-for="series in chart.series" :key="series.key">
                  <th scope="col" class="py-1 text-end font-medium">{{ seriesName(series.key) }}</th>
                  <th v-if="compare && series.previous" scope="col" class="py-1 text-end font-medium">{{ seriesName(series.key) }} · {{ t("admin.reports.sales.chartPrevious") }}</th>
                </template>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(bucket, index) in chart.buckets" :key="bucket.from" data-slot="report-chart-row" class="border-t">
                <th scope="row" class="py-1 text-start font-normal">{{ bucketPeriod(bucket, lang) }}<span v-if="bucket.partial" class="text-muted-foreground"> ({{ t("admin.reports.sales.soFar") }})</span></th>
                <template v-for="series in chart.series" :key="series.key">
                  <td class="py-1 text-end tabular-nums" dir="auto">{{ format(series.values[index] ?? null, series.format) }}</td>
                  <td v-if="compare && series.previous" class="py-1 text-end tabular-nums" dir="auto">{{ format(series.previous[index] ?? null, series.format) }}</td>
                </template>
              </tr>
            </tbody>
          </table>
        </div>
        <template v-else>
          <p v-if="allZero" data-slot="report-chart-empty" class="text-muted-foreground m-0 text-sm">{{ t("admin.reports.sales.noData") }}</p>
          <div v-if="!seen" class="bg-muted/40 h-64 w-full rounded-md sm:h-72" />
          <AsyncChart v-else :chart="chart" :compare="compare" :bucket-size="bucketSize" :summary="summary" :labels="labels" :slot-name="slotName" />
        </template>
      </div>
    </CardContent>
  </Card>
</template>
