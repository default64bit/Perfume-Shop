<script setup lang="ts">
// Storefront empty state (Figma `Empty state` 170:513): an icon, a title, one explanatory line and
// optional actions. Purely visual; the caller owns the copy and what the actions do.
defineProps<{ title: string; description?: string }>();
</script>

<template>
  <div data-slot="empty-state" class="flex flex-col items-center gap-3 px-4 py-16 text-center">
    <span v-if="$slots.icon" class="text-shop-muted" aria-hidden="true"><slot name="icon" /></span>
    <h2 class="text-shop-ink text-lg font-semibold">{{ title }}</h2>
    <p v-if="description" class="text-shop-muted max-w-sm text-sm">{{ description }}</p>
    <div v-if="$slots.actions" class="mt-2 flex flex-wrap justify-center gap-2">
      <slot name="actions" />
    </div>
  </div>
</template>
