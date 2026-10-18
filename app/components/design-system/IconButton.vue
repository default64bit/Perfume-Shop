<script setup lang="ts">
// 44 px round icon control. Renders a link when `to` is given, otherwise a button.
defineProps<{ label: string; to?: string }>();
const NuxtLink = resolveComponent("NuxtLink");
</script>

<template>
  <component
    :is="to ? NuxtLink : 'button'"
    v-bind="to ? { to } : { type: 'button' }"
    :aria-label="label"
    class="bg-shop-surface border-shop-line text-shop-ink hover:bg-shop-soft focus-visible:ring-shop-ring ring-offset-shop-bg rounded-shop-pill relative inline-grid size-11 place-items-center border outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
  >
    <slot />
  </component>
</template>
