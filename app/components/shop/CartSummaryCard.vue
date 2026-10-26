<script setup lang="ts">
import type { CheckoutBlock, FreeDeliveryHint } from "~~/shared/utils/cart-summary";
import { formatToman } from "~~/shared/utils/mega-menu";

// The cart page's Summary card (checkout spec "Cart page"): the estimated subtotal, the note that
// delivery and discounts are worked out at checkout, the free-delivery hint when a threshold is set,
// and Checkout. Below `lg` the sticky bar carries the subtotal and Checkout instead of this card's button.
defineProps<{ subtotal: number; hint: FreeDeliveryHint | null; disabled: boolean; reason: CheckoutBlock | null }>();
const emit = defineEmits<{ checkout: [] }>();
const { t, locale } = useI18n();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const amount = (toman: number) => formatToman(toman, lang.value);
</script>

<template>
  <section data-slot="cart-summary" aria-labelledby="cart-summary-title" class="bg-shop-surface border-shop-line rounded-shop-panel flex flex-col gap-4 border p-6">
    <h2 id="cart-summary-title" class="text-shop-ink text-lg font-semibold">{{ t("cart.page.summaryTitle") }}</h2>
    <div class="flex items-center justify-between text-sm">
      <span class="text-shop-muted">{{ t("cart.dropdown.subtotal") }}</span>
      <span data-slot="cart-subtotal" class="text-shop-ink text-base font-semibold">{{ t("cart.dropdown.price", { price: amount(subtotal) }) }}</span>
    </div>
    <p data-slot="cart-calculated-note" class="text-shop-muted text-xs">{{ t("cart.page.calculatedAtCheckout") }}</p>
    <p v-if="hint" data-slot="cart-free-delivery" class="text-shop-ink bg-shop-soft rounded-xl px-3 py-2 text-sm">
      <template v-if="hint.kind === 'threshold'">{{ t("cart.page.freeDelivery.threshold", { price: amount(hint.thresholdToman) }) }}</template>
      <template v-else>{{ t("cart.page.freeDelivery.remaining", { price: amount(hint.remainingToman) }) }}</template>
    </p>
    <div class="max-lg:hidden">
      <CartCheckoutAction block :disabled="disabled" :reason="reason" @checkout="emit('checkout')" />
    </div>
  </section>
</template>
