<script setup lang="ts">
/** Figma Order card 127:405 */
defineProps<{
  id: string
  state: string
  paymentRef?: string
  totalLabel?: string
}>()
</script>

<template>
  <article class="rounded-lg border border-border bg-card p-4">
    <div class="flex items-center justify-between gap-3">
      <OrderStatusBadge :state="state" />
      <p v-if="totalLabel" class="text-sm text-muted-foreground">{{ totalLabel }}</p>
    </div>
    <p class="mt-3 text-sm font-medium">{{ id }}</p>
    <p v-if="paymentRef" class="mt-1 text-xs text-muted-foreground">{{ paymentRef }}</p>
    <div v-if="$slots.default" class="mt-3 space-y-2 border-t border-border pt-3">
      <slot />
    </div>
  </article>
</template>
