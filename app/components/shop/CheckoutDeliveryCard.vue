<script setup lang="ts">
import ShopCheckbox from "~/components/design-system/ShopCheckbox.vue";
import { formatToman } from "~~/shared/utils/mega-menu";

// "Delivery and gift wrap" (checkout spec; Figma `Checkout / Discount and gift wrap`): the delivery row
// shows the fee, or Free once merchandise after discount reaches the threshold, with the free-delivery
// hint; the gift-wrap checkbox shows its fee and is absent while the fee is unset. Packaging only: no
// gift message. Every number is the live quote's.
const { t, locale } = useI18n();
const ctx = useCheckoutContext();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const price = (toman: number) => t("cart.dropdown.price", { price: formatToman(toman, lang.value) });
const delivery = computed(() => ctx.quote.value?.delivery ?? null);
const hint = computed(() => {
  const d = delivery.value;
  const quote = ctx.quote.value;
  if (!d || !quote) return null;
  const afterDiscount = quote.merchandiseToman - (quote.discount?.amountToman ?? 0);
  return d.free ? t("checkout.delivery.hintFree", { price: formatToman(d.thresholdToman, lang.value) }) : t("checkout.delivery.hintAdd", { price: formatToman(d.thresholdToman - afterDiscount, lang.value) });
});
</script>

<template>
  <section data-slot="checkout-delivery" aria-labelledby="checkout-delivery-title" class="bg-shop-surface border-shop-line rounded-shop-panel flex flex-col gap-4 border p-6">
    <h2 id="checkout-delivery-title" class="text-shop-ink text-lg font-semibold">{{ t("checkout.delivery.title") }}</h2>
    <div class="bg-shop-soft rounded-shop-card flex min-h-11.5 items-center justify-between gap-3 px-4 text-sm">
      <span class="text-shop-ink font-medium">{{ t("checkout.delivery.row") }}</span>
      <span v-if="delivery" data-slot="checkout-delivery-fee" class="text-shop-ink">{{ delivery.free ? t("checkout.delivery.free") : price(delivery.chargeToman) }}</span>
      <span v-else aria-hidden="true" class="bg-shop-line h-4 w-20 animate-pulse rounded-full motion-reduce:animate-none" />
    </div>
    <p class="text-shop-muted text-sm">{{ t("checkout.delivery.note") }}</p>
    <p v-if="hint" data-slot="checkout-free-delivery-hint" class="text-shop-muted text-sm">{{ hint }}</p>
    <ShopCheckbox v-if="ctx.giftWrapAvailable.value" v-model="ctx.form.giftWrap" data-slot="checkout-gift-wrap">
      {{ t("checkout.delivery.giftWrap") }}
      <template #end>
        <span data-slot="checkout-gift-wrap-fee" class="text-shop-muted text-sm">{{ price(ctx.quote.value!.giftWrap.feeToman!) }}</span>
      </template>
    </ShopCheckbox>
    <p v-if="ctx.giftWrapAvailable.value" class="text-shop-muted -mt-2 text-xs">{{ t("checkout.delivery.giftWrapNote") }}</p>
  </section>
</template>
