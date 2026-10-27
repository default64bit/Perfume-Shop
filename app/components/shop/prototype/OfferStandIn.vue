<script setup lang="ts">
import type { Tint } from "./offers-data";

// Decorative stand-in for a promotion image. A real upload is not part of this prototype.
defineProps<{ image: boolean; tint: Tint }>();

const bg: Record<Tint, string> = {
  rose: "bg-shop-tint-rose",
  sage: "bg-shop-tint-sage",
  lavender: "bg-shop-tint-lavender",
  inverse: "bg-shop-inverse",
};
</script>

<template>
  <div class="relative overflow-hidden" :class="bg[tint]" aria-hidden="true">
    <template v-if="image">
      <div class="bg-shop-surface/80 shadow-shop-md absolute top-[14%] left-1/2 h-[72%] w-[30%] -translate-x-1/2 rounded-t-[45%] rounded-b-md" />
      <div class="absolute inset-x-0 bottom-0 h-2/5 bg-linear-to-t from-black/50 to-transparent" />
    </template>
  </div>
</template>
