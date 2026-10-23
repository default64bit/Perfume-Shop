<script setup lang="ts">
// Placeholder with the geometry of three transaction rows. Decorative: hidden from assistive
// technology; the page announces loading once.
</script>

<template>
  <div data-slot="wallet-history-skeleton" aria-hidden="true" class="bg-shop-surface border-shop-line rounded-shop-panel flex animate-pulse flex-col divide-y border motion-reduce:animate-none">
    <div v-for="n in 3" :key="n" class="border-shop-line flex items-start justify-between gap-4 px-6 py-4">
      <div class="flex flex-col gap-2">
        <div class="bg-shop-soft h-4 w-28 rounded-full" />
        <div class="bg-shop-soft h-3 w-16 rounded-full" />
        <div class="bg-shop-soft h-3 w-40 rounded-full" />
      </div>
      <div class="bg-shop-soft h-4 w-20 rounded-full" />
    </div>
  </div>
</template>
