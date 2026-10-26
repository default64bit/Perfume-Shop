<script setup lang="ts">
// The submit button of the summary and of the phone bar (checkout spec "Checkout page"): "Continue to
// payment", or "Place order" when the wallet pays everything. It waits (disabled, busy) while the
// numbers on screen belong to an earlier input, so a press always confirms the total the shopper sees,
// and shows a spinner (keeping its size) while the order is being placed.
const { t } = useI18n();
const ctx = useCheckoutContext();
const label = computed(() => (ctx.quote.value && ctx.quote.value.gatewayAmountToman === 0 ? t("checkout.summary.placeOrder") : t("checkout.summary.continue")));
const disabled = computed(() => !ctx.quote.value || ctx.quoteApi.stale.value || ctx.quoteApi.failure.value !== null || ctx.submitting.value);
</script>

<template>
  <ShopButton data-slot="checkout-submit" class="w-full" :loading="ctx.submitting.value" :disabled="disabled" :aria-busy="ctx.quoteApi.stale.value || ctx.submitting.value ? 'true' : undefined" @click="ctx.submit()">{{ label }}</ShopButton>
</template>
