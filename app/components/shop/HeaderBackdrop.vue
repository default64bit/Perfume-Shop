<script setup lang="ts">
// The one backdrop for header overlays (cart popover, avatar menu): a full-viewport tint with an
// even, light blur. It lives inside the header's stacking context so the header controls are blurred
// with the page, and the control that opened the overlay is raised above it by its own `z-20`.
</script>

<template>
  <div data-slot="header-scrim" class="bg-shop-scrim fixed inset-0 z-10 backdrop-blur-(--shop-scrim-blur)" aria-hidden="true" />
</template>
