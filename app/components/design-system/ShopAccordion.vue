<script setup lang="ts">
import { IconMinus, IconPlus } from "@tabler/icons-vue";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "~/components/ui/accordion";

// Storefront accordion wrapper (Figma FAQ item): stacked rounded rows with a +/- indicator, built on
// the shared accordion primitive so Reka UI's keyboard and ARIA behavior is kept. Single-open and
// collapsible. Bodies are plain text with line breaks preserved: never rendered as markup.
defineProps<{ items: { id: string; title: string; body: string }[]; defaultOpen?: string }>();
</script>

<template>
  <Accordion type="single" collapsible :default-value="defaultOpen" class="gap-3">
    <AccordionItem
      v-for="item in items"
      :key="item.id"
      :value="item.id"
      class="bg-shop-surface border-shop-line rounded-shop-card border px-5 not-last:border-b"
    >
      <AccordionTrigger class="py-4 text-base hover:no-underline">
        {{ item.title }}
        <template #icon>
          <IconPlus aria-hidden="true" data-slot="accordion-trigger-icon" class="text-shop-muted size-4 shrink-0 group-aria-expanded/accordion-trigger:hidden" />
          <IconMinus aria-hidden="true" data-slot="accordion-trigger-icon" class="text-shop-muted hidden size-4 shrink-0 group-aria-expanded/accordion-trigger:inline" />
        </template>
      </AccordionTrigger>
      <AccordionContent force-mount>
        <p data-slot="faq-answer" class="text-shop-muted pb-4 text-sm leading-relaxed whitespace-pre-line">{{ item.body }}</p>
      </AccordionContent>
    </AccordionItem>
  </Accordion>
</template>
