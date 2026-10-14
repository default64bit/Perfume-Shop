<script setup lang="ts">
/** Figma Note chip 39:22 / 39:18 */
defineProps<{
  label: string
  selected?: boolean
}>()
</script>

<template>
  <button
    type="button"
    class="inline-flex items-center rounded-full border px-4 py-2 text-sm transition-colors"
    :class="selected
      ? 'border-primary bg-primary text-primary-foreground'
      : 'border-border bg-card text-foreground hover:bg-muted'"
  >
    {{ label }}
  </button>
</template>
