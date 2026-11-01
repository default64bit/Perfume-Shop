<script setup lang="ts">
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { useChartStyle } from "~/composables/admin/useChartStyle";
import { useCountUp } from "~/composables/admin/useCountUp";
import MicroBar from "./MicroBar.vue";

// One state of the Order pipeline: its name and the number of orders in it (counting up once). A state with
// orders links to the Orders list filtered to it; an empty one is muted and has no link.
const props = defineProps<{ label: string; count: number; to: { path: string; query: Record<string, string> }; max?: number }>();
const chartStyle = useChartStyle();
const { num } = useAdminOrderFormat();
const shown = useCountUp(computed(() => props.count));
</script>

<template>
  <li data-slot="order-pipeline-status" :data-count="count" class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1 text-sm" :class="count === 0 && 'text-muted-foreground'">
    <NuxtLink v-if="count > 0" :to="to" class="hover:text-foreground flex flex-1 items-center justify-between gap-3 underline-offset-4 hover:underline">
      <span>{{ label }}</span>
      <span class="font-semibold tabular-nums" :aria-label="num(count)">{{ num(shown) }}</span>
    </NuxtLink>
    <template v-else>
      <span>{{ label }}</span>
      <span class="tabular-nums" aria-hidden="true">{{ num(0) }}</span>
      <span class="sr-only">{{ num(0) }}</span>
    </template>
    <MicroBar v-if="chartStyle === 'pro'" :value="count" :max="max ?? 0" class="basis-full" />
  </li>
</template>
