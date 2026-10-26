<script setup lang="ts">
// Placeholder with the geometry of `AccountForm`, so the card keeps its height and nothing jumps when
// the account arrives. Decorative: hidden from assistive technology; the page announces loading once.
</script>

<template>
  <div data-slot="account-skeleton" aria-hidden="true" class="flex animate-pulse flex-col gap-6 motion-reduce:animate-none">
    <div class="bg-shop-surface border-shop-line rounded-shop-panel flex flex-col gap-4 border p-6">
      <div class="grid gap-4 md:grid-cols-2">
        <div v-for="n in 2" :key="n" class="flex flex-col gap-2">
          <div class="bg-shop-soft h-3 w-20 rounded-full" />
          <div class="bg-shop-soft rounded-shop-card h-12" />
        </div>
      </div>
      <div class="flex flex-col gap-2">
        <div class="bg-shop-soft h-3 w-14 rounded-full" />
        <div class="bg-shop-soft rounded-shop-card h-12" />
      </div>
    </div>
    <div class="bg-shop-soft rounded-shop-pill h-10.25 w-20" />
  </div>
</template>
