<script setup lang="ts">
// The checking and creating state (spec "The Import page"): an animated perfume bottle filling, never a
// percentage, with a sentence saying what is happening and what is true.
defineProps<{ title: string; text: string }>();
</script>

<template>
  <div class="flex flex-col items-center gap-4 rounded-xl border px-6 py-12 text-center" role="status" aria-live="polite">
    <svg viewBox="0 0 120 140" class="size-32" aria-hidden="true">
      <defs><clipPath id="catalog-import-bottle"><rect x="30" y="50" width="60" height="80" rx="10" /></clipPath></defs>
      <rect x="50" y="14" width="20" height="14" rx="3" class="fill-muted-foreground/60" />
      <rect x="54" y="28" width="12" height="22" class="fill-muted-foreground/40" />
      <g clip-path="url(#catalog-import-bottle)"><rect class="liquid fill-primary/70" x="20" y="60" width="90" height="90" /></g>
      <rect x="30" y="50" width="60" height="80" rx="10" fill="none" stroke="currentColor" stroke-width="3" class="text-foreground" />
    </svg>
    <p class="text-base font-medium">{{ title }}</p>
    <p class="text-muted-foreground max-w-prose text-sm">{{ text }}</p>
  </div>
</template>

<style scoped>
.liquid { animation: slosh 2.4s ease-in-out infinite; transform-origin: center; }
@keyframes slosh { 0%, 100% { transform: translateY(18px) rotate(-3deg); } 50% { transform: translateY(-6px) rotate(3deg); } }
@media (prefers-reduced-motion: reduce) { .liquid { animation: none; } }
</style>
