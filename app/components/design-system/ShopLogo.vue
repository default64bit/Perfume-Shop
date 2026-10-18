<script setup lang="ts">
// Placeholder mark and name until the owner supplies them: the name is one translation key
// (`shop.name`) and the mark is a rounded square, so replacing both touches only this file and that key.
const { t } = useI18n();
const routes = useShopRoutes();
</script>

<template>
  <NuxtLink
    :to="routes.home()"
    class="focus-visible:ring-shop-ring ring-offset-shop-bg inline-flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
  >
    <span
      aria-hidden="true"
      class="bg-shop-inverse text-shop-inverse-ink grid size-9 place-items-center rounded-[10px] text-sm font-semibold"
    >
      {{ t("shop.name").charAt(0) }}
    </span>
    <span class="text-shop-ink text-base font-semibold">{{ t("shop.name") }}</span>
  </NuxtLink>
</template>
