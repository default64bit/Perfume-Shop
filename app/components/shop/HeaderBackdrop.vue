<script setup lang="ts">
// The one backdrop for header overlays (cart dropdown, avatar menu): a full-viewport tint with an
// even, light blur. It sits inside the header's stacking context (z-40, below the z-50 menu panels),
// so the header is blurred with the page while the trigger that opened the overlay, raised by its own
// `z-20`, stays above it. The header must not carry a `backdrop-filter` itself (see SiteHeader).
</script>

<template>
  <div
    data-slot="header-scrim"
    class="bg-shop-scrim fixed inset-0 z-10 backdrop-blur-(--shop-scrim-blur)"
    aria-hidden="true"
  />
</template>
