<script setup lang="ts">
/** Figma FAQ 41:121 / 41:122 — uses Accordion */
defineProps<{
  value: string
  question: string
}>()
</script>

<template>
  <AccordionItem :value="value">
    <AccordionTrigger class="text-base">
      {{ question }}
    </AccordionTrigger>
    <AccordionContent>
      <slot />
    </AccordionContent>
  </AccordionItem>
</template>
