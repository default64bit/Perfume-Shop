<script setup lang="ts">
/** Figma Why card 41:120 */
defineProps<{
  number: string
  title: string
  body: string
}>()
</script>

<template>
  <Card class="border-0 shadow-none">
    <CardHeader>
      <p class="text-sm font-medium text-muted-foreground">{{ number }}</p>
      <CardTitle>{{ title }}</CardTitle>
    </CardHeader>
    <CardContent>
      <p class="text-sm leading-relaxed text-muted-foreground">{{ body }}</p>
    </CardContent>
  </Card>
</template>
