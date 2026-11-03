<script setup lang="ts">
import type { HTMLAttributes } from "vue";
import { cn } from "@/lib/utils";

// 44 px round icon control. Renders a link when `to` is given, otherwise a button. The caller's
// `class` is merged (not appended) so a position override such as `absolute` replaces the base
// `relative` instead of losing to it in the stylesheet's utility order.
const props = defineProps<{ label: string; to?: string; class?: HTMLAttributes["class"] }>();
const NuxtLink = resolveComponent("NuxtLink");
</script>

<template>
  <component
    :is="to ? NuxtLink : 'button'"
    v-bind="to ? { to } : { type: 'button' }"
    :aria-label="label"
    :class="cn('bg-shop-surface border-shop-line text-shop-ink hover:bg-shop-soft focus-visible:ring-shop-ring ring-offset-shop-bg rounded-shop-pill relative inline-grid size-11 place-items-center border outline-none focus-visible:ring-2 focus-visible:ring-offset-2', props.class)"
  >
    <slot />
  </component>
</template>
