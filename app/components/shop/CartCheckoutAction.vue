<script setup lang="ts">
import type { CheckoutBlock } from "~~/shared/utils/cart-summary";
import ShopButton from "~/components/design-system/ShopButton.vue";

// The Checkout button and, when it is blocked, the reason line it points to (checkout spec "Cart
// page"). The gate itself lives in `useCartCheckout`; this only draws it.
const props = defineProps<{ disabled: boolean; reason: CheckoutBlock | null; block?: boolean; describedby?: string }>();
const emit = defineEmits<{ checkout: [] }>();
const { t } = useI18n();
const reasonId = useId();
const reasonKey = computed(() => (props.reason === "closed" ? "closed" : "unavailableLines"));
</script>

<template>
  <div class="flex flex-col gap-2">
    <ShopButton data-slot="cart-checkout" :class="block && 'w-full'" :disabled="disabled" :aria-describedby="reason ? reasonId : describedby" @click="emit('checkout')">{{ t("cart.page.checkout") }}</ShopButton>
    <p v-if="reason" :id="reasonId" data-slot="cart-checkout-reason" class="text-shop-muted text-xs">{{ t(`cart.page.blocked.${reasonKey}`) }}</p>
  </div>
</template>
