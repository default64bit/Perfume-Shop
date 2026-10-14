<script setup lang="ts">
/** Figma Filter chip 61:85 */
defineProps<{
  label: string
  selected?: boolean
}>()
</script>

<template>
  <button
    type="button"
    class="inline-flex items-center rounded-full border px-3 py-1.5 text-xs font-medium transition-colors"
    :class="selected
      ? 'border-primary bg-primary text-primary-foreground'
      : 'border-border bg-card text-muted-foreground hover:text-foreground'"
  >
    {{ label }}
  </button>
</template>
