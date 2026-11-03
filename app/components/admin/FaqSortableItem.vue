<script setup lang="ts">
import { cn } from "@/lib/utils";
import { useSortableItem } from "~/composables/admin/useSortableItem";

// One FAQ entry of the FAQ tab's list (admin-shop-content spec "FAQ tab", ADR-0032): a drop target, dragged by the
// `[data-slot="faq-grip"]` button inside it, in a one-column list (vertical axis) in both views. A table row marks the
// landing side with a line on its cells; a card with a bar above or below it.
const props = withDefaults(defineProps<{ itemKey: string; as: "tr" | "div"; enabled?: boolean }>(), { enabled: false });
const element = ref<HTMLElement | null>(null);
const { indicator, dragging } = useSortableItem({
  element,
  handleSelector: '[data-slot="faq-grip"]',
  active: () => props.enabled,
  itemKey: () => props.itemKey,
  axis: "y",
  // The tab's one monitor reports the drop (`useSortableMonitor`).
  onDrop: () => {},
});
const ROW = "hover:bg-muted/50 border-b transition-colors [&[data-drop=before]>td]:shadow-[inset_0_2px_0_0_var(--primary)] [&[data-drop=after]>td]:shadow-[inset_0_-2px_0_0_var(--primary)]";
</script>

<template>
  <tr v-if="as === 'tr'" ref="element" data-slot="faq-item" :data-faq="itemKey" :data-drop="indicator?.placement" :class="cn(ROW, dragging && 'opacity-60')">
    <slot />
  </tr>
  <div v-else ref="element" data-slot="faq-item" :data-faq="itemKey" :data-drop="indicator?.placement" :class="cn('relative flex min-w-0', dragging && 'opacity-60')">
    <slot />
    <span
      v-if="indicator"
      aria-hidden="true"
      data-slot="faq-drop-indicator"
      :class="['bg-primary pointer-events-none absolute inset-x-0 z-20 h-1 rounded-full', indicator.placement === 'before' ? '-top-1.5' : '-bottom-1.5']"
    />
  </div>
</template>
