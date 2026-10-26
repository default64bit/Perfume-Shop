<script setup lang="ts">
import { useCartPopover } from "~/composables/useCartPopover";

// The header dropdown footer (cart spec "Cart size limits and header dropdown"): View cart (outline)
// and Checkout (primary), Checkout blocked by the same rules as the cart page.
const { t } = useI18n();
const routes = useShopRoutes();
const checkout = useCartCheckout();
const popover = useCartPopover();
const reasonId = useId();

function onCheckout() {
  popover.close();
  checkout.proceed();
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <div class="grid grid-cols-2 gap-2">
      <NuxtLink
        :to="routes.cart()"
        data-slot="cart-view"
        class="rounded-shop-pill bg-shop-surface text-shop-ink border-shop-line hover:bg-shop-soft focus-visible:ring-shop-ring ring-offset-shop-bg inline-flex h-10.25 items-center justify-center border px-5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
      >
        {{ t("cart.page.viewCart") }}
      </NuxtLink>
      <CartCheckoutAction block :disabled="checkout.disabled.value" :reason="null" :describedby="checkout.reason.value ? reasonId : undefined" @checkout="onCheckout" />
    </div>
    <p v-if="checkout.reason.value" :id="reasonId" data-slot="cart-checkout-reason" class="text-shop-muted text-xs">{{ t(`cart.page.blocked.${checkout.reason.value}`) }}</p>
  </div>
</template>
