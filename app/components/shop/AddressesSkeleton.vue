<script setup lang="ts">
// Placeholder with the geometry of two `AddressRow`s and the Add address button, so the list keeps
// its height when the addresses arrive. Decorative: hidden from assistive technology; the page
// announces loading once.
</script>

<template>
  <div data-slot="addresses-skeleton" aria-hidden="true" class="flex animate-pulse flex-col gap-3 motion-reduce:animate-none">
    <div v-for="n in 2" :key="n" class="bg-shop-surface border-shop-line rounded-shop-card flex items-start gap-4 border p-5">
      <div class="bg-shop-soft mt-1 size-4 shrink-0 rounded-full" />
      <div class="flex flex-1 flex-col gap-2">
        <div class="bg-shop-soft h-4 w-24 rounded-full" />
        <div class="bg-shop-soft h-3 w-2/3 rounded-full" />
        <div class="bg-shop-soft h-3 w-1/2 rounded-full" />
        <div class="bg-shop-soft h-3 w-28 rounded-full" />
      </div>
    </div>
    <div class="bg-shop-soft rounded-shop-pill mt-3 h-10.25 w-32" />
  </div>
</template>
