<script setup lang="ts">
// Placeholder with the geometry of `ShopProductCard` (square photo and the fixed-height rows), so the
// grid keeps its height and nothing jumps when the first batch arrives. Decorative: hidden from
// assistive technology; the grid announces the loading state once.
</script>

<template>
  <div
    data-slot="shop-skeleton"
    aria-hidden="true"
    class="bg-shop-surface border-shop-line rounded-shop-card flex animate-pulse flex-col gap-2 overflow-hidden border px-2 pt-2 pb-3 motion-reduce:animate-none lg:gap-3 lg:rounded-3xl lg:px-3 lg:pt-3 lg:pb-4"
  >
    <div class="bg-shop-soft lg:rounded-shop-card aspect-square rounded-xl" />
    <div class="flex flex-col gap-1.5 lg:gap-2">
      <div class="flex flex-col gap-0.5">
        <div class="flex h-4 items-center lg:h-5"><div class="bg-shop-soft h-3 w-1/3 rounded-full" /></div>
        <div class="flex h-10 flex-col justify-center gap-1.5 lg:h-12"><div class="bg-shop-soft h-4 w-full rounded-full" /><div class="bg-shop-soft h-4 w-2/3 rounded-full" /></div>
      </div>
      <div class="flex h-5 gap-1 lg:h-6"><div class="bg-shop-soft rounded-shop-pill h-full w-14" /><div class="bg-shop-soft rounded-shop-pill h-full w-12" /></div>
      <div class="flex h-4 items-center lg:h-5"><div class="bg-shop-soft h-3 w-1/4 rounded-full" /></div>
      <div class="flex items-end justify-between gap-2 pt-1">
        <div class="flex flex-1 flex-col justify-end gap-1.5"><div class="bg-shop-soft h-3 w-1/4 rounded-full" /><div class="bg-shop-soft h-5 w-2/3 rounded-full lg:h-6" /></div>
        <div class="bg-shop-soft rounded-shop-pill size-7 shrink-0 lg:size-9" />
      </div>
    </div>
  </div>
</template>
