<script setup lang="ts">
import { BarController, BarElement, CategoryScale, Chart as ChartJS, LinearScale, LineController, LineElement, PointElement, type ChartOptions } from "chart.js";
import { Bar, Line } from "vue-chartjs";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { useChartStyle } from "~/composables/admin/useChartStyle";
import { useChartTheme } from "~/composables/admin/useChartTheme";
import type { ReportChart } from "~~/shared/schemas/admin-analytics";
import type { BucketSize } from "~~/shared/utils/chart-buckets";
import { bucketLabel, bucketPeriod, compactTick } from "~~/shared/utils/chart-format";

// A report's main chart in the admin's Chart style (ADR-0031): one or two series per bucket, as bars or as a line (a rate with
// no denominator is a gap), with the previous period's series beside them when comparison is on. The unfinished or cut-off
// bucket is hatched (bars) or dashed (a line). The canvas draws left to right (`direction: ltr`) and `fa` mirrors the axis.
// Hover, tap and Left/Right show an HTML tooltip; the chart is hidden from assistive technology and the table view is the
// accessible equivalent. Lazy chunk: chart.js is imported only when the report shows it.
ChartJS.register(BarController, BarElement, CategoryScale, LinearScale, LineController, LineElement, PointElement);

const props = defineProps<{ chart: ReportChart; compare: boolean; bucketSize: BucketSize; summary: string; labels: Record<string, string>; slotName: string }>();
const { t, money, num, decimal, locale } = useAdminOrderFormat();
const lang = computed<"fa" | "en">(() => (locale.value === "en" ? "en" : "fa"));
const mirrored = computed(() => lang.value === "fa");
const chartStyle = useChartStyle();
const tokens = useChartTheme(chartStyle);
const isLine = computed(() => props.chart.series.every((series) => series.kind === "line"));
const percent = computed(() => props.chart.series.every((series) => series.format === "percent"));

const reducedMotion = ref(false);
const narrow = ref(false);
onMounted(() => {
  reducedMotion.value = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const query = window.matchMedia("(max-width: 639px)");
  narrow.value = query.matches;
  query.addEventListener("change", (event) => (narrow.value = event.matches));
});

const active = ref<number | null>(null);
const frame = ref<HTMLElement | null>(null);
const chartRef = ref<{ chart?: ChartJS } | null>(null);
const tip = reactive({ left: 0, top: 0 });
const minus = (text: string) => text.replace(/^-/, "−");
const show = (value: number | null, kind: "money" | "count" | "percent") => (value === null ? "—" : kind === "money" ? minus(money(value)) : kind === "percent" ? t("admin.reports.percent", { n: decimal(value) }) : num(value));
const name = (key: string) => props.labels[key] ?? key;
const withPrevious = computed(() => props.compare && props.chart.series.some((series) => series.previous));
/** The index of the first current dataset (the previous period's dataset is drawn before it). */
const anchor = computed(() => (withPrevious.value && props.chart.series[0]?.previous ? 1 : 0));

const tooltip = computed(() => {
  const index = active.value;
  const bucket = index === null ? null : props.chart.buckets[index];
  if (index === null || !bucket) return null;
  return {
    period: bucketPeriod(bucket, lang.value),
    partial: bucket.partial,
    lines: props.chart.series.map((series) => ({
      key: series.key,
      text: `${name(series.key)}: ${show(series.values[index] ?? null, series.format)}`,
      previous: props.compare && series.previous ? `${t("admin.reports.sales.chartPrevious")}: ${show(series.previous[index] ?? null, series.format)}` : null,
    })),
  };
});
function place(index: number | null) {
  active.value = index;
  const element = index === null ? null : chartRef.value?.chart?.getDatasetMeta(anchor.value).data[index];
  if (element && frame.value) {
    const width = frame.value.clientWidth;
    tip.left = Math.min(Math.max(element.x, 90), Math.max(90, width - 90));
    tip.top = Math.max(0, element.y - 8);
  }
}
const indexAt = (event: PointerEvent): number | null => {
  const hit = chartRef.value?.chart?.getElementsAtEventForMode(event, "index", { intersect: false }, false)[0];
  return hit ? hit.index : null;
};
const onPointer = (event: PointerEvent) => place(indexAt(event));
const onKeyDown = (event: KeyboardEvent) => {
  if (event.key === "Escape") return place(null);
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  const last = props.chart.buckets.length - 1;
  const step = (event.key === "ArrowRight" ? 1 : -1) * (mirrored.value ? -1 : 1);
  place(active.value === null ? (step > 0 ? 0 : last) : Math.min(last, Math.max(0, active.value + step)));
};

function hatch(color: string, ground: string): CanvasPattern | string {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 8;
  const context = canvas.getContext("2d");
  if (!context) return color;
  context.fillStyle = ground;
  context.fillRect(0, 0, 8, 8);
  context.strokeStyle = color;
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(-2, 10);
  context.lineTo(10, -2);
  context.moveTo(-2, 2);
  context.lineTo(2, -2);
  context.moveTo(6, 10);
  context.lineTo(10, 6);
  context.stroke();
  return context.createPattern(canvas, "repeat") ?? color;
}

const radius = computed(() => (chartStyle.value === "pro" ? 2 : 6));
const data = computed(() => {
  const palette = tokens.value;
  const labels = props.chart.buckets.map((bucket) => bucketLabel(bucket, props.bucketSize, lang.value));
  const partial = props.chart.buckets.map((bucket) => bucket.partial);
  const datasets = props.chart.series.flatMap((series, order) => {
    const color = order === 0 ? palette.bar : palette.barNegative;
    const base = { label: name(series.key), maxBarThickness: 28 };
    const current = isLine.value
      ? { ...base, data: [...series.values], borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 3, pointBackgroundColor: color, tension: 0.25, spanGaps: false, segment: { borderDash: (ctx: { p1DataIndex: number }) => (partial[ctx.p1DataIndex] ? [4, 4] : undefined) } }
      : {
          ...base,
          data: [...series.values],
          backgroundColor: series.values.map((value, index) => {
            const fill = (value ?? 0) < 0 ? palette.barNegative : color;
            return partial[index] ? hatch(fill, palette.hatch) : fill;
          }),
          borderColor: series.values.map((_, index) => (index === active.value ? palette.focus : "transparent")),
          borderWidth: 2,
          borderRadius: radius.value,
          borderSkipped: false as const,
          minBarLength: 3,
        };
    if (!props.compare || !series.previous) return [current];
    const previous = isLine.value
      ? { ...base, label: `${name(series.key)} · ${t("admin.reports.sales.chartPrevious")}`, data: props.chart.buckets.map((_, index) => series.previous![index] ?? null), borderColor: palette.barDim, backgroundColor: palette.barDim, borderWidth: 2, borderDash: [4, 4], pointRadius: 2, tension: 0.25, spanGaps: false }
      : { ...base, label: `${name(series.key)} · ${t("admin.reports.sales.chartPrevious")}`, data: props.chart.buckets.map((_, index) => series.previous![index] ?? null), backgroundColor: palette.barDim, borderWidth: 0, borderRadius: radius.value, minBarLength: 3 };
    return [previous, current];
  });
  return { labels, datasets };
});
const allZero = computed(() => props.chart.series.every((series) => series.values.every((value) => !value)));
const options = computed<ChartOptions<"bar" | "line">>(() => ({
  responsive: true,
  maintainAspectRatio: false,
  animation: reducedMotion.value ? false : { duration: 500 },
  events: [],
  plugins: { legend: { display: false }, tooltip: { enabled: false } },
  scales: {
    x: { reverse: mirrored.value, grid: { display: false }, border: { display: false }, ticks: { color: tokens.value.text, maxRotation: 0, minRotation: 0, autoSkip: true, maxTicksLimit: narrow.value ? 5 : 10 } },
    y: {
      position: mirrored.value ? "right" : "left",
      beginAtZero: true,
      ...(percent.value ? { max: 100 } : {}),
      suggestedMax: allZero.value ? 1 : undefined,
      border: { display: false },
      grid: { color: tokens.value.grid },
      ticks: { color: tokens.value.text, maxTicksLimit: 5, callback: (value) => (percent.value ? t("admin.reports.percent", { n: num(Number(value)) }) : compactTick(Number(value), lang.value)) },
    },
  },
}));
</script>

<template>
  <div class="flex flex-col gap-2">
    <div
      ref="frame"
      data-slot="report-chart"
      :data-chart-for="slotName"
      :data-chart-style="chartStyle"
      tabindex="0"
      role="img"
      :aria-label="summary"
      class="focus-visible:ring-ring/50 relative h-64 w-full touch-pan-y rounded-md outline-none select-none focus-visible:ring-[3px] sm:h-72 [direction:ltr]"
      @pointerdown="onPointer"
      @pointermove="onPointer"
      @pointerleave="place(null)"
      @keydown="onKeyDown"
      @blur="place(null)"
    >
      <Line v-if="isLine" ref="chartRef" :data="data as never" :options="options as never" aria-hidden="true" />
      <Bar v-else ref="chartRef" :data="data as never" :options="options as never" aria-hidden="true" />
      <div
        v-if="tooltip"
        data-slot="report-tooltip"
        :dir="mirrored ? 'rtl' : 'ltr'"
        class="bg-popover text-popover-foreground pointer-events-none absolute z-10 w-max max-w-56 -translate-x-1/2 -translate-y-full rounded-md border px-3 py-2 text-xs shadow-md"
        :style="{ left: `${tip.left}px`, top: `${tip.top}px` }"
      >
        <p class="m-0 font-medium">{{ tooltip.period }}</p>
        <p v-if="tooltip.partial" class="text-muted-foreground m-0">{{ t("admin.reports.sales.soFar") }}</p>
        <template v-for="line in tooltip.lines" :key="line.key">
          <p class="m-0 tabular-nums">{{ line.text }}</p>
          <p v-if="line.previous" class="text-muted-foreground m-0 tabular-nums">{{ line.previous }}</p>
        </template>
      </div>
    </div>
    <ul class="text-muted-foreground m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs" data-slot="report-legend">
      <li v-for="(series, order) in chart.series" :key="series.key" class="inline-flex items-center gap-1.5">
        <span class="inline-block size-2.5 rounded-sm" :style="{ background: order === 0 ? tokens.bar : tokens.barNegative }" aria-hidden="true" />{{ name(series.key) }}
      </li>
      <li v-if="compare && chart.series.some((series) => series.previous)" class="inline-flex items-center gap-1.5">
        <span class="inline-block size-2.5 rounded-sm" :style="{ background: tokens.barDim }" aria-hidden="true" />{{ t("admin.reports.sales.chartPrevious") }}
      </li>
    </ul>
  </div>
</template>
