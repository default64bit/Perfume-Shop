<script setup lang="ts">
// Placeholder mark and name until the owner supplies them: the name is one translation key
// (`shop.name`) and the mark is a rounded square, so replacing both touches only this file and that key.
const { t } = useI18n();
const routes = useShopRoutes();
</script>

<template>
  <NuxtLink
    :to="routes.home()"
    class="focus-visible:ring-shop-ring ring-offset-shop-bg inline-flex justify-center items-center gap-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
  >
    <!-- <span
      aria-hidden="true"
      class="bg-shop-inverse text-shop-inverse-ink grid size-9 place-items-center rounded-[10px] text-sm font-semibold"
    >
      {{ t("shop.name").charAt(0) }}
    </span> -->
    <img src="/logo.webp" alt="logo" class="size-11 lg:size-16 dark:invert-100" />
    <img src="/logo-text.svg" :alt="t('shop.name')" class="h-10 w-auto pt-2 lg:h-14 lg:pt-3 dark:invert-100" />
    <!-- <span class="text-shop-ink text-3xl font-bold">{{ t("shop.name") }}</span> -->
  </NuxtLink>
</template>
