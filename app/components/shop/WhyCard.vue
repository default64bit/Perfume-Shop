<script setup lang="ts">
/** Figma Why card 41:120 */
defineProps<{
  number: string
  title: string
  body: string
}>()
</script>

<template>
  <article class="space-y-3 rounded-lg bg-card p-6">
    <p class="text-sm font-medium text-muted-foreground">{{ number }}</p>
    <h3 class="text-lg font-semibold text-foreground">{{ title }}</h3>
    <p class="text-sm leading-relaxed text-muted-foreground">{{ body }}</p>
  </article>
</template>
