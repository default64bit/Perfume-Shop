<script setup lang="ts">
// Primary pill button (Figma `inverse` fill). Native `<button>`; forwards attributes and events.
// `loading` keeps the label in layout (invisible) and overlays a spinner, so neither the height nor
// the width changes when a request starts; the button is disabled and `aria-busy` meanwhile.
import { IconLoader2 } from "@tabler/icons-vue";
import type { HTMLAttributes } from "vue";
import { cn } from "@/lib/utils";

withDefaults(defineProps<{ type?: "button" | "submit"; loading?: boolean; disabled?: boolean; class?: HTMLAttributes["class"] }>(), {
  type: "button",
  loading: false,
  disabled: false,
  class: undefined,
});
</script>

<template>
  <button
    :type="type"
    :disabled="disabled || loading"
    :aria-busy="loading ? 'true' : undefined"
    :data-loading="loading || undefined"
    :class="
      cn(
        'bg-shop-inverse text-shop-inverse-ink rounded-shop-pill focus-visible:ring-shop-ring ring-offset-shop-bg relative inline-flex h-10.25 cursor-pointer items-center justify-center px-5 text-sm font-medium whitespace-nowrap outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50 data-loading:disabled:cursor-progress data-loading:disabled:opacity-100',
        $props.class,
      )
    "
  >
    <span data-slot="button-label" class="inline-flex items-center justify-center" :class="{ invisible: loading }"><slot /></span>
    <IconLoader2 v-if="loading" data-slot="button-spinner" aria-hidden="true" class="absolute size-4 animate-spin" />
  </button>
</template>
