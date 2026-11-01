<script setup lang="ts">
import type { DrawnChartStyle } from "~/composables/admin/useChartTheme";

// A small preview of a Chart style for the picker: five bars drawn with that style's own named colours, so it follows
// the theme. Decorative (the style's name beside it carries the meaning).
defineProps<{ style: DrawnChartStyle }>();
const gradientId = useId();
const BARS = [10, 18, 13, 22, 16] as const;
</script>

<template>
  <svg data-slot="chart-style-thumbnail" :data-style="style" viewBox="0 0 60 28" width="60" height="28" aria-hidden="true" focusable="false" class="size-auto h-7 w-[60px] shrink-0" dir="ltr">
    <defs v-if="style === 'glow'">
      <linearGradient :id="gradientId" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" class="[stop-color:var(--chart-glow-bar)]" />
        <stop offset="1" class="[stop-color:var(--chart-glow-bar-fade)]" />
      </linearGradient>
    </defs>
    <rect
      v-for="(height, index) in BARS"
      :key="index"
      :x="4 + index * 11"
      :y="26 - height"
      width="7"
      :height="height"
      :rx="style === 'glow' ? 3.5 : 2.5"
      :fill="style === 'glow' ? `url(#${gradientId})` : 'var(--chart-soft-bar)'"
      :class="style === 'glow' && index !== 3 && 'opacity-60'"
    />
  </svg>
</template>
