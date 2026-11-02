<script setup lang="ts">
// Placeholder with the geometry of `ShopProductCard` (compact below `lg`, desktop from `lg`), so the
// grid keeps its height and nothing jumps when the first batch arrives. Decorative: hidden from
// assistive technology; the grid announces the loading state once.
</script>

<template>
  <div
    data-slot="shop-skeleton"
    aria-hidden="true"
    class="bg-shop-surface border-shop-line rounded-shop-card flex animate-pulse flex-col gap-2 overflow-hidden border px-2 pt-2 pb-3 motion-reduce:animate-none lg:gap-3 lg:rounded-3xl lg:px-3 lg:pt-3 lg:pb-4"
  >
    <div class="bg-shop-soft aspect-[149/132] rounded-xl lg:aspect-[392/248] lg:rounded-shop-card" />
    <div class="flex flex-col gap-1.5">
      <div class="bg-shop-soft h-3 w-1/3 rounded-full" />
      <div class="bg-shop-soft h-4 w-2/3 rounded-full" />
      <div class="bg-shop-soft h-3 w-1/2 rounded-full" />
    </div>
  </div>
</template>
