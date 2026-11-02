<script setup lang="ts">
// Placeholder with the geometry of three order cards. Decorative: hidden from assistive technology; the
// page announces loading once.
</script>

<template>
  <div data-slot="orders-skeleton" aria-hidden="true" class="flex animate-pulse flex-col gap-3 motion-reduce:animate-none">
    <div v-for="n in 3" :key="n" class="bg-shop-surface border-shop-line rounded-shop-panel flex flex-col gap-4 border p-5">
      <div class="flex items-center justify-between gap-4">
        <div class="bg-shop-soft h-6 w-32 rounded-full" />
        <div class="bg-shop-soft h-4 w-24 rounded-full" />
      </div>
      <div class="flex gap-3">
        <div class="bg-shop-soft h-20 w-44 rounded-2xl" />
        <div class="bg-shop-soft hidden h-20 w-44 rounded-2xl sm:block" />
      </div>
    </div>
  </div>
</template>
