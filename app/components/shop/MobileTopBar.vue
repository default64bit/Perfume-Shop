<script setup lang="ts">
import ShopLogo from "~/components/design-system/ShopLogo.vue";
</script>

<template>
  <header class="bg-shop-bg border-shop-line sticky top-0 z-40 flex h-15 items-center justify-between border-b px-4" data-slot="mobile-top-bar">
    <ShopLogo />
    <div class="flex items-center gap-2">
      <LanguageSwitch variant="mobile-bar" />
      <AppearanceSwitch variant="mobile-bar" />
    </div>
  </header>
</template>
