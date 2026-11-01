<script setup lang="ts">
// A small line of daily counts (the New accounts sparkline). It draws once when it appears, unless the admin prefers
// reduced motion, and has no axes: the figure beside it carries the number. The words are for screen readers.
const props = defineProps<{ counts: readonly number[]; label: string }>();
const W = 120;
const H = 32;
const PAD = 2;
const points = computed(() => {
  const max = Math.max(1, ...props.counts);
  const step = props.counts.length > 1 ? (W - PAD * 2) / (props.counts.length - 1) : 0;
  return props.counts.map((count, i) => `${(PAD + i * step).toFixed(1)},${(H - PAD - (count / max) * (H - PAD * 2)).toFixed(1)}`).join(" ");
});
</script>

<template>
  <svg data-slot="accounts-sparkline" :viewBox="`0 0 ${W} ${H}`" dir="ltr" role="img" :aria-label="label" preserveAspectRatio="none" class="text-[hsl(var(--dashboard-hue)_70%_38%)] dark:text-[hsl(var(--dashboard-hue)_80%_72%)] h-10 w-full">
    <polyline :points="points" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" pathLength="1" class="sparkline-line" />
  </svg>
</template>

<style scoped>
.sparkline-line {
  stroke-dasharray: 1;
  stroke-dashoffset: 0;
}
@media (prefers-reduced-motion: no-preference) {
  .sparkline-line {
    animation: sparkline-draw 700ms ease-out both;
  }
}
@keyframes sparkline-draw {
  from {
    stroke-dashoffset: 1;
  }
  to {
    stroke-dashoffset: 0;
  }
}
</style>
