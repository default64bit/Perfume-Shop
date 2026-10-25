<script setup lang="ts">
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { formatToman } from "~~/shared/utils/mega-menu";
import { useCartStore } from "~/stores/cart";

// The cart as the header dropdown shows it (shop-page spec "Header cart dropdown content"): bottle
// count, one row per line, the estimated subtotal of purchasable lines, and a `footer` slot (View cart
// and Checkout, from the checkout effort). Lines that can no longer be bought stay visible, dimmed,
// with a reason and a trash. The shown price is the current one from the availability check; the
// stored price is never rewritten.
defineSlots<{ footer?: () => unknown }>();

const { t, locale } = useI18n();
const cart = useCartStore();
const { rows, subtotal, check } = useCartRows();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const digits = (n: number) => toLocaleDigits(String(n), lang.value);
const money = (amount: number) => t("cart.dropdown.price", { price: formatToman(amount, lang.value) });
</script>

<template>
  <div data-slot="cart-content" class="flex min-h-0 flex-col gap-4">
    <p data-slot="cart-count" class="text-shop-muted text-sm">{{ t("cart.dropdown.count", { count: digits(cart.totalBottles) }, cart.totalBottles) }}</p>

    <p v-if="check.failed.value" data-slot="cart-check-failed" class="text-shop-muted text-xs">
      {{ t("cart.dropdown.checkFailed") }}
      <button type="button" class="text-shop-ink focus-visible:ring-shop-ring rounded-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-2" @click="check.retry()">{{ t("cart.dropdown.retry") }}</button>
    </p>

    <ul data-slot="cart-lines" class="-mx-2 flex max-h-[min(50dvh,24rem)] flex-col gap-3 overflow-y-auto px-2 py-1">
      <CartLineRow v-for="row in rows" :key="`${row.line.perfumeId}:${row.line.sizeMl}`" :row="row" />
    </ul>

    <div class="border-shop-line flex items-center justify-between border-t pt-3 text-sm">
      <span class="text-shop-muted">{{ t("cart.dropdown.subtotal") }}</span>
      <span data-slot="cart-subtotal" class="text-shop-ink font-semibold">{{ money(subtotal) }}</span>
    </div>

    <div v-if="$slots.footer" data-slot="cart-footer"><slot name="footer" /></div>
  </div>
</template>
