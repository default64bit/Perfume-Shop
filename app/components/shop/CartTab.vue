<script setup lang="ts">
import { IconShoppingBag } from "@tabler/icons-vue";

// The phone Cart tab (checkout spec "Cart page"): a link to the cart page with the counter badge and
// the cart's flight target. The interim cart drawer it replaced is gone.
defineProps<{ tabClass: (string | boolean)[] | string; active: boolean }>();
const { t } = useI18n();
const routes = useShopRoutes();
const { badge, badgeText, announcement } = useCartBadge();
</script>

<template>
  <span data-slot="cart-live" role="status" aria-live="polite" class="sr-only">{{ announcement }}</span>
  <NuxtLink :to="routes.cart()" data-slot="cart-tab" data-cart-target :aria-current="active ? 'page' : undefined" :class="tabClass">
    <span class="relative">
      <span data-cart-bell class="grid origin-top place-items-center"><IconShoppingBag aria-hidden="true" :size="22" /></span>
      <CartBadge :visible="!!badge" :text="badgeText" compact />
    </span>
    <span>{{ t("nav.cart") }}</span>
  </NuxtLink>
</template>
