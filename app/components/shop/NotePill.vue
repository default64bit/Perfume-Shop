<script setup lang="ts">
/** Figma Note pill 61:86 */
defineProps<{
  label: string
  selected?: boolean
}>()
</script>

<template>
  <button
    type="button"
    class="inline-flex items-center rounded-full px-3 py-1 text-xs transition-colors"
    :class="selected
      ? 'bg-primary text-primary-foreground'
      : 'bg-muted text-muted-foreground hover:text-foreground'"
  >
    {{ label }}
  </button>
</template>
