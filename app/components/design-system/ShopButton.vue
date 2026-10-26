<script setup lang="ts">
// Pill button. `primary` is the Figma `inverse` fill; `outline` is the card fill with a border (the
// Add address pill). Native `<button>`; forwards attributes and events. An optional `icon` slot is
// drawn before the label (decorative, `aria-hidden`).
// `loading` keeps the label in layout (invisible) and overlays a spinner, so neither the height nor
// the width changes when a request starts; the button is disabled and `aria-busy` meanwhile.
import { IconLoader2 } from "@tabler/icons-vue";
import { cva } from "class-variance-authority";
import type { HTMLAttributes } from "vue";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "rounded-shop-pill focus-visible:ring-shop-ring ring-offset-shop-bg relative inline-flex h-10.25 cursor-pointer items-center justify-center px-5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50 data-loading:disabled:cursor-progress data-loading:disabled:opacity-100",
  {
    variants: {
      variant: {
        primary: "bg-shop-inverse text-shop-inverse-ink hover:opacity-90",
        outline: "bg-shop-surface text-shop-ink border-shop-line hover:bg-shop-soft border",
      },
    },
    defaultVariants: { variant: "primary" },
  },
);

withDefaults(
  defineProps<{
    type?: "button" | "submit";
    variant?: "primary" | "outline";
    loading?: boolean;
    disabled?: boolean;
    class?: HTMLAttributes["class"];
  }>(),
  { type: "button", variant: "primary", loading: false, disabled: false, class: undefined },
);
</script>

<template>
  <button
    :type="type"
    :disabled="disabled || loading"
    :aria-busy="loading ? 'true' : undefined"
    :data-loading="loading || undefined"
    :data-variant="variant"
    :class="cn(buttonVariants({ variant }), $props.class)"
  >
    <span data-slot="button-label" class="inline-flex items-center justify-center" :class="{ invisible: loading }">
      <span v-if="$slots.icon" data-slot="button-icon" aria-hidden="true" class="me-2 inline-flex shrink-0 items-center"><slot name="icon" /></span>
      <slot />
    </span>
    <IconLoader2 v-if="loading" data-slot="button-spinner" aria-hidden="true" class="absolute size-4 animate-spin" />
  </button>
</template>
