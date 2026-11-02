<script setup lang="ts">
// Placeholder with the geometry of three favorite rows. Decorative: hidden from assistive
// technology; the page announces loading once.
</script>

<template>
  <div data-slot="favorites-skeleton" aria-hidden="true" class="flex animate-pulse flex-col gap-3 motion-reduce:animate-none">
    <div v-for="n in 3" :key="n" class="bg-shop-surface border-shop-line rounded-shop-card flex items-center gap-3 border px-3 py-3">
      <div class="bg-shop-soft h-[72px] w-16 shrink-0 rounded-xl" />
      <div class="flex flex-1 flex-col gap-2">
        <div class="bg-shop-soft h-4 w-40 rounded-full" />
        <div class="bg-shop-soft h-3 w-28 rounded-full" />
      </div>
      <div class="bg-shop-soft h-4 w-14 rounded-full" />
    </div>
  </div>
</template>
