<script setup lang="ts">
// Primary pill button (Figma `inverse` fill). Native `<button>`; forwards every attribute and event.
defineProps<{ type?: "button" | "submit" }>();
</script>

<template>
  <button
    :type="type ?? 'button'"
    class="bg-shop-inverse cursor-pointer text-shop-inverse-ink rounded-shop-pill focus-visible:ring-shop-ring ring-offset-shop-bg inline-flex h-10.25 items-center justify-center px-5 text-sm font-medium whitespace-nowrap outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50"
  >
    <slot />
  </button>
</template>
