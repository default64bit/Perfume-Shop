<script setup lang="ts">
import { BarController, BarElement, CategoryScale, Chart as ChartJS, LinearScale, type ChartOptions } from "chart.js";
import { Bar } from "vue-chartjs";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { useChartStyle } from "~/composables/admin/useChartStyle";
import { useChartTheme } from "~/composables/admin/useChartTheme";
import type { SalesReport } from "~~/shared/schemas/admin-analytics";
import { bucketLabel, bucketPeriod, compactTick } from "~~/shared/utils/chart-format";

// The Sales report's Net sales chart in the admin's Chart style (ADR-0031): net sales per bucket, negative allowed, with
// the previous period's buckets beside them when comparison is on. The unfinished or cut-off bucket is hatched. The canvas
// draws left to right (`direction: ltr`) and `fa` mirrors the axis. Hover, tap and Left/Right show an HTML tooltip; the
// chart is hidden from assistive technology and the table view is the accessible equivalent. Lazy chunk: chart.js is
// imported only when the report shows it.
ChartJS.register(BarController, BarElement, CategoryScale, LinearScale);

const props = defineProps<{ report: SalesReport; compare: boolean; summary: string }>();
const { t, money, num, locale } = useAdminOrderFormat();
const lang = computed<"fa" | "en">(() => (locale.value === "en" ? "en" : "fa"));
const mirrored = computed(() => lang.value === "fa");
const chartStyle = useChartStyle();
const tokens = useChartTheme(chartStyle);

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
const tooltip = computed(() => {
  const index = active.value;
  const bucket = index === null ? null : props.report.buckets[index];
  if (index === null || !bucket) return null;
  const previous = props.compare ? props.report.previousBuckets[index] : undefined;
  return {
    period: bucketPeriod(bucket, lang.value),
    partial: bucket.partial,
    net: minus(money(bucket.netSales)),
    orders: num(bucket.paidOrders),
    previous: previous ? `${bucketPeriod(previous, lang.value)}: ${minus(money(previous.netSales))}` : null,
  };
});
function place(index: number | null) {
  active.value = index;
  const element = index === null ? null : chartRef.value?.chart?.getDatasetMeta(props.compare ? 1 : 0).data[index];
  if (element && frame.value) {
    const width = frame.value.clientWidth;
    tip.left = Math.min(Math.max(element.x, 90), Math.max(90, width - 90));
    tip.top = Math.max(0, element.y - 8);
  }
}
const indexAt = (event: PointerEvent): number | null => {
  const chart = chartRef.value?.chart;
  const hit = chart?.getElementsAtEventForMode(event, "index", { intersect: false }, false)[0];
  return hit ? hit.index : null;
};
const onPointer = (event: PointerEvent) => place(indexAt(event));
const onKeyDown = (event: KeyboardEvent) => {
  if (event.key === "Escape") return place(null);
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  const last = props.report.buckets.length - 1;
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

const data = computed(() => {
  const palette = tokens.value;
  const labels = props.report.buckets.map((bucket) => bucketLabel(bucket, props.report.bucketSize, lang.value));
  const current = {
    label: t("admin.reports.sales.chartCurrent"),
    data: props.report.buckets.map((bucket) => bucket.netSales),
    backgroundColor: props.report.buckets.map((bucket) => {
      const color = bucket.netSales < 0 ? palette.barNegative : palette.bar;
      return bucket.partial ? hatch(color, palette.hatch) : color;
    }),
    borderColor: props.report.buckets.map((_, index) => (index === active.value ? palette.focus : "transparent")),
    borderWidth: 2,
    borderRadius: chartStyle.value === "pro" ? 2 : 6,
    borderSkipped: false as const,
    maxBarThickness: 28,
    minBarLength: 3,
  };
  const previous = {
    label: t("admin.reports.sales.chartPrevious"),
    data: props.report.buckets.map((_, index) => props.report.previousBuckets[index]?.netSales ?? null),
    backgroundColor: palette.barDim,
    borderWidth: 0,
    borderRadius: chartStyle.value === "pro" ? 2 : 6,
    maxBarThickness: 28,
    minBarLength: 3,
  };
  return { labels, datasets: props.compare ? [previous, current] : [current] };
});
const allZero = computed(() => props.report.buckets.every((bucket) => bucket.netSales === 0) && (!props.compare || props.report.previousBuckets.every((bucket) => bucket.netSales === 0)));
const options = computed<ChartOptions<"bar">>(() => ({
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
      suggestedMax: allZero.value ? 1 : undefined,
      border: { display: false },
      grid: { color: tokens.value.grid },
      ticks: { color: tokens.value.text, maxTicksLimit: 5, callback: (value) => compactTick(Number(value), lang.value) },
    },
  },
}));
</script>

<template>
  <div class="flex flex-col gap-2">
    <div
      ref="frame"
      data-slot="sales-report-chart"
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
      <Bar ref="chartRef" :data="data" :options="options" aria-hidden="true" />
      <div
        v-if="tooltip"
        data-slot="sales-report-tooltip"
        :dir="mirrored ? 'rtl' : 'ltr'"
        class="bg-popover text-popover-foreground pointer-events-none absolute z-10 w-max max-w-56 -translate-x-1/2 -translate-y-full rounded-md border px-3 py-2 text-xs shadow-md"
        :style="{ left: `${tip.left}px`, top: `${tip.top}px` }"
      >
        <p class="m-0 font-medium">{{ tooltip.period }}</p>
        <p v-if="tooltip.partial" class="text-muted-foreground m-0">{{ t("admin.reports.sales.soFar") }}</p>
        <p class="m-0 tabular-nums">{{ t("admin.reports.sales.netSales") }}: {{ tooltip.net }}</p>
        <p class="m-0 tabular-nums">{{ t("admin.reports.sales.paidOrders") }}: {{ tooltip.orders }}</p>
        <p v-if="tooltip.previous" class="text-muted-foreground m-0 tabular-nums">{{ t("admin.reports.sales.chartPrevious") }} · {{ tooltip.previous }}</p>
      </div>
    </div>
    <ul class="text-muted-foreground m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs" data-slot="sales-report-legend">
      <li class="inline-flex items-center gap-1.5"><span class="inline-block size-2.5 rounded-sm" :style="{ background: tokens.bar }" aria-hidden="true" />{{ t("admin.reports.sales.chartCurrent") }}</li>
      <li v-if="compare" class="inline-flex items-center gap-1.5"><span class="inline-block size-2.5 rounded-sm" :style="{ background: tokens.barDim }" aria-hidden="true" />{{ t("admin.reports.sales.chartPrevious") }}</li>
    </ul>
  </div>
</template>
