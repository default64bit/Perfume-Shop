<script setup lang="ts">
// The loading state of the perfume view: a photo block and text lines in the `soft` token.
const { t } = useI18n();
</script>

<template>
  <div
    role="status"
    :aria-label="t('shop.perfume.loading')"
    data-slot="perfume-skeleton"
    class="bg-shop-surface border-shop-line rounded-shop-panel flex animate-pulse flex-col gap-6 border p-4 motion-reduce:animate-none lg:grid lg:grid-cols-2 lg:gap-8 lg:p-6"
  >
    <div class="bg-shop-soft rounded-shop-card aspect-square" />
    <div class="flex flex-col gap-3">
      <div class="bg-shop-soft h-3 w-24 rounded" />
      <div class="bg-shop-soft h-8 w-3/4 rounded" />
      <div class="bg-shop-soft h-3 w-1/2 rounded" />
      <div class="bg-shop-soft h-20 w-full rounded" />
      <div class="bg-shop-soft h-12 w-full rounded" />
    </div>
  </div>
</template>
