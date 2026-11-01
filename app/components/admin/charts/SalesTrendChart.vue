<script setup lang="ts">
import { BarController, BarElement, CategoryScale, Chart as ChartJS, LinearScale, type ChartOptions, type ScriptableContext } from "chart.js";
import { Bar } from "vue-chartjs";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { useChartStyle } from "~/composables/admin/useChartStyle";
import { useChartTheme } from "~/composables/admin/useChartTheme";
import type { SalesTrend } from "~~/shared/schemas/admin-dashboard";
import { bucketLabel, bucketPeriod, compactTick } from "~~/shared/utils/chart-format";

// The Sales trend bar chart, in the admin's Chart style: Soft (flat pill bars), Glow (bars that fade into the card, with
// the buckets out of focus dimmed) or Pro (thin up/down bars of net sales over dim, wider paid-order-count bars) (admin-analytics spec "Chart library and base chart rules", "Chart styles", ADR-0031). This file is the lazy chunk: it registers only the parts a bar chart uses and is loaded by the module
// once the chart scrolls into view after hydration. Our own HTML tooltip replaces the library's: a tap pins it, a
// horizontal drag scrubs it, Left/Right step it in visual direction and Escape hides it. The unfinished bucket is
// hatched; the canvas draws left to right (`direction: ltr`) and `fa` mirrors the axis (newest at the left, the
// y-axis on the right).
ChartJS.register(BarController, BarElement, CategoryScale, LinearScale);

const props = defineProps<{ trend: SalesTrend; summary: string; allZero: boolean }>();
const { t, money, num, locale } = useAdminOrderFormat();
const lang = computed<"fa" | "en">(() => (locale.value === "en" ? "en" : "fa"));
const mirrored = computed(() => lang.value === "fa");
const chartStyle = useChartStyle();
const glow = computed(() => chartStyle.value === "glow");
const pro = computed(() => chartStyle.value === "pro");
const tokens = useChartTheme(chartStyle);

const reducedMotion = ref(false);
const narrow = ref(false);
const playMotion = ref(true);
onMounted(() => {
  reducedMotion.value = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const query = window.matchMedia("(max-width: 639px)");
  narrow.value = query.matches;
  query.addEventListener("change", (event) => (narrow.value = event.matches));
  // Motion plays once, on first draw (a range change mounts a fresh chart); a refetch updates in place.
  window.setTimeout(() => (playMotion.value = false), 900);
});

// --- the tooltip ----------------------------------------------------------------------------
const active = ref<number | null>(null);
const pinned = ref(false);
const chartRef = ref<{ chart?: ChartJS } | null>(null);
const frame = ref<HTMLElement | null>(null);
const announcement = ref("");
const tip = reactive({ left: 0, top: 0 });

const minus = (text: string) => text.replace(/^-/, "−");
const tooltipRows = computed(() => {
  const bucket = active.value === null ? null : props.trend.buckets[active.value];
  if (!bucket) return null;
  return {
    period: bucketPeriod(bucket, lang.value),
    partial: bucket.partial,
    net: minus(money(bucket.netSales)),
    orders: num(bucket.paidOrders),
  };
});
const spoken = computed(() => (tooltipRows.value ? `${tooltipRows.value.period}${tooltipRows.value.partial ? `, ${t("admin.dashboard.salesTrend.soFar")}` : ""}: ${t("admin.dashboard.salesTrend.netSales")} ${tooltipRows.value.net}, ${t("admin.dashboard.salesTrend.paidOrders")} ${tooltipRows.value.orders}` : ""));

function place(index: number | null) {
  active.value = index;
  if (index === null) {
    announcement.value = "";
    return;
  }
  const chart = chartRef.value?.chart;
  const element = chart?.getDatasetMeta(0).data[index];
  if (element && frame.value) {
    const width = frame.value.clientWidth;
    tip.left = Math.min(Math.max(element.x, 90), Math.max(90, width - 90));
    const value = props.trend.buckets[index]!.netSales;
    tip.top = Math.max(0, value < 0 ? chart!.scales.y!.getPixelForValue(0) : element.y - 8);
  }
  nextTick(() => (announcement.value = spoken.value));
}
const indexAt = (event: PointerEvent): number | null => {
  const chart = chartRef.value?.chart;
  if (!chart) return null;
  const hit = chart.getElementsAtEventForMode(event, "index", { intersect: false }, false)[0];
  return hit ? hit.index : null;
};
const onPointerDown = (event: PointerEvent) => {
  const index = indexAt(event);
  if (index === null) return;
  pinned.value = true;
  place(index);
};
const onPointerMove = (event: PointerEvent) => {
  const touchDrag = event.pointerType !== "mouse" && event.buttons > 0;
  if (!touchDrag && (event.pointerType !== "mouse" || pinned.value)) return;
  const index = indexAt(event);
  if (index !== null) place(index);
};
const onPointerLeave = (event: PointerEvent) => {
  if (event.pointerType === "mouse" && !pinned.value) place(null);
};
const hide = () => {
  pinned.value = false;
  place(null);
};
const onKeyDown = (event: KeyboardEvent) => {
  if (event.key === "Escape") return hide();
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  const last = props.trend.buckets.length - 1;
  // Data runs oldest to newest; in `fa` the newest bucket is at the left, so visual Left is one step newer.
  const step = (event.key === "ArrowRight" ? 1 : -1) * (mirrored.value ? -1 : 1);
  pinned.value = true;
  place(active.value === null ? (step > 0 ? 0 : last) : Math.min(last, Math.max(0, active.value + step)));
};
// A tap elsewhere ends a pinned tooltip.
const onOutside = (event: PointerEvent) => {
  if (pinned.value && frame.value && !frame.value.contains(event.target as Node)) hide();
};
onMounted(() => document.addEventListener("pointerdown", onOutside));
onBeforeUnmount(() => document.removeEventListener("pointerdown", onOutside));
watch(() => props.trend, () => place(active.value === null ? null : Math.min(active.value, props.trend.buckets.length - 1)));

// --- the data and options -----------------------------------------------------------------------
/** A diagonal-stripe pattern in the bar's colour for the unfinished bucket. */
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

/**
 * Glow: each bar is a gradient from its solid end (the value) to the card at the baseline; while a tooltip is open the
 * other buckets are dimmed. The unfinished bucket keeps the hatch. Tokens are read inside, so a theme or style change
 * repaints with nothing stale.
 */
function glowFill(context: ScriptableContext<"bar">): CanvasGradient | CanvasPattern | string {
  const palette = tokens.value;
  const bucket = props.trend.buckets[context.dataIndex];
  if (!bucket) return palette.bar;
  const negative = bucket.netSales < 0;
  const dimmed = active.value !== null && active.value !== context.dataIndex;
  const solid = negative ? palette.barNegative : dimmed ? palette.barDim : palette.bar;
  if (bucket.partial) return hatch(negative ? palette.barNegative : palette.bar, palette.hatch);
  const element = context.chart.getDatasetMeta(context.datasetIndex).data[context.dataIndex] as unknown as { y?: number; base?: number } | undefined;
  if (!element || element.y === undefined || element.base === undefined) return solid;
  const gradient = context.chart.ctx.createLinearGradient(0, element.y, 0, element.base === element.y ? element.y + 1 : element.base);
  gradient.addColorStop(0, solid);
  gradient.addColorStop(1, negative ? palette.barNegativeFade : dimmed ? palette.barDimFade : palette.barFade);
  return gradient;
}

const data = computed(() => {
  const palette = tokens.value;
  const colorOf = (value: number, partial: boolean) => {
    const color = value < 0 ? palette.barNegative : palette.bar;
    return partial ? hatch(color, palette.hatch) : color;
  };
  const net = {
    label: t("admin.dashboard.salesTrend.netSales"),
    data: props.trend.buckets.map((bucket) => bucket.netSales),
    backgroundColor: glow.value ? glowFill : props.trend.buckets.map((bucket) => colorOf(bucket.netSales, bucket.partial)),
    borderColor: props.trend.buckets.map((_, index) => (index === active.value ? palette.focus : "transparent")),
    borderWidth: 2,
    borderRadius: glow.value ? 14 : pro.value ? 2 : 6,
    borderSkipped: false as const,
    maxBarThickness: pro.value ? 8 : 32,
    minBarLength: 3,
    ...(pro.value ? { order: 1, grouped: false } : {}),
  };
  // Pro: the paid-order counts are dim bars behind the thin up/down bars, on their own hidden scale.
  const orders = {
    label: t("admin.dashboard.salesTrend.paidOrders"),
    data: props.trend.buckets.map((bucket) => bucket.paidOrders),
    yAxisID: "orders",
    backgroundColor: palette.barDim,
    borderWidth: 0,
    borderRadius: 2,
    maxBarThickness: 24,
    order: 2,
    grouped: false,
  };
  return {
    labels: props.trend.buckets.map((bucket) => bucketLabel(bucket, props.trend.bucketSize, lang.value)),
    datasets: pro.value ? [net, orders] : [net],
  };
});

const options = computed<ChartOptions<"bar">>(() => ({
  responsive: true,
  maintainAspectRatio: false,
  animation: playMotion.value && !reducedMotion.value ? { duration: 700 } : false,
  events: [],
  plugins: { legend: { display: false }, tooltip: { enabled: false } },
  scales: {
    x: {
      reverse: mirrored.value,
      grid: { display: false },
      border: { display: false },
      ticks: { color: tokens.value.text, maxRotation: 0, minRotation: 0, autoSkip: true, maxTicksLimit: narrow.value ? 6 : 10 },
    },
    y: {
      position: mirrored.value ? "right" : "left",
      beginAtZero: true,
      suggestedMax: props.allZero ? 1 : undefined,
      border: { display: false },
      grid: { color: tokens.value.grid },
      ticks: { color: tokens.value.text, maxTicksLimit: 5, callback: (value) => compactTick(Number(value), lang.value) },
    },
    // The order counts sit in the lower part of the chart so the net bars stay readable over them.
    ...(pro.value ? { orders: { display: false, beginAtZero: true, max: Math.max(1, ...props.trend.buckets.map((bucket) => bucket.paidOrders)) * 2.2 } } : {}),
  },
}));
</script>

<template>
  <div class="flex flex-col gap-2">
    <div
      ref="frame"
      data-slot="sales-trend-chart"
      :data-chart-style="chartStyle"
      tabindex="0"
      role="img"
      :aria-label="summary"
      class="focus-visible:ring-ring/50 relative h-56 w-full touch-pan-y rounded-md outline-none select-none focus-visible:ring-[3px] sm:h-64 [direction:ltr]"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerleave="onPointerLeave"
      @keydown="onKeyDown"
      @blur="pinned || place(null)"
    >
      <Bar ref="chartRef" :data="data" :options="options" aria-hidden="true" />
      <div
        v-if="tooltipRows"
        data-slot="sales-trend-tooltip"
        :data-partial="tooltipRows.partial"
        :dir="mirrored ? 'rtl' : 'ltr'"
        class="bg-popover text-popover-foreground pointer-events-none absolute z-10 w-max max-w-44 -translate-x-1/2 -translate-y-full rounded-md border px-3 py-2 text-xs shadow-md"
        :style="{ left: `${tip.left}px`, top: `${tip.top}px` }"
      >
        <p class="m-0 font-medium">{{ tooltipRows.period }}</p>
        <p v-if="tooltipRows.partial" data-slot="sales-trend-so-far" class="text-muted-foreground m-0">{{ t("admin.dashboard.salesTrend.soFar") }}</p>
        <p class="m-0 tabular-nums">{{ t("admin.dashboard.salesTrend.netSales") }}: {{ tooltipRows.net }}</p>
        <p class="m-0 tabular-nums">{{ t("admin.dashboard.salesTrend.paidOrders") }}: {{ tooltipRows.orders }}</p>
      </div>
    </div>
    <p class="sr-only" role="status" aria-live="polite" data-slot="sales-trend-announcement">{{ announcement }}</p>
  </div>
</template>
