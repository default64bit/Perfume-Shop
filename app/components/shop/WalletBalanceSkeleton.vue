<script setup lang="ts">
// Placeholder with the geometry of `WalletBalanceCard`, so the page keeps its height when the balance
// arrives. Decorative: hidden from assistive technology; the page announces loading once.
</script>

<template>
  <div data-slot="wallet-balance-skeleton" aria-hidden="true" class="bg-shop-surface border-shop-line rounded-shop-panel flex animate-pulse flex-col gap-4 border p-6 motion-reduce:animate-none">
    <div class="flex flex-col gap-2">
      <div class="bg-shop-soft h-3 w-20 rounded-full" />
      <div class="bg-shop-soft h-10 w-56 rounded-full" />
    </div>
    <div class="bg-shop-soft rounded-shop-card h-16" />
    <div class="bg-shop-soft rounded-shop-pill h-10.25 w-32" />
  </div>
</template>
