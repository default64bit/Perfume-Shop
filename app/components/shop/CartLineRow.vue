<script setup lang="ts">
import { IconMinus, IconPlus, IconTrash } from "@tabler/icons-vue";
import { CART_MAX_QUANTITY } from "~~/shared/utils/cart";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { formatToman } from "~~/shared/utils/mega-menu";
import { useCartStore } from "~/stores/cart";
import type { CartRow } from "~/composables/useCartRows";
import ShopPriceRow from "~/components/shop/ShopPriceRow.vue";

// One cart line, as the header dropdown and the cart page show it (shop-page spec "Header cart dropdown
// content"; checkout spec "Cart page"): photo, name, size, unit price, the quantity control (trash at 1,
// plus disabled at 5) and, on the page, the line subtotal. A line that can no longer be bought is dimmed
// with its reason and only a Remove action.
const props = defineProps<{ row: CartRow; showLineSubtotal?: boolean }>();
const { t, locale } = useI18n();
const cart = useCartStore();
const routes = useShopRoutes();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const digits = (n: number) => toLocaleDigits(String(n), lang.value);
const money = (amount: number) => t("cart.dropdown.price", { price: formatToman(amount, lang.value) });
const key = computed(() => ({ perfumeId: props.row.line.perfumeId, sizeMl: props.row.line.sizeMl }));
</script>

<template>
  <li data-slot="cart-line" :data-purchasable="row.purchasable ? 'true' : 'false'" class="flex items-start gap-3">
    <NuxtImg
      :src="row.line.image.url"
      :alt="row.line.image.alt[lang] || row.name"
      width="64"
      height="80"
      loading="lazy"
      class="bg-shop-soft h-20 w-16 shrink-0 rounded-xl object-cover"
      :class="row.purchasable ? '' : 'opacity-50'"
    />
    <div class="flex min-w-0 flex-1 flex-col gap-1">
      <NuxtLink :to="routes.perfume(row.line.slug)" class="focus-visible:ring-shop-ring truncate rounded-sm text-sm font-medium outline-none focus-visible:ring-2" :class="row.purchasable ? 'text-shop-ink' : 'text-shop-muted'">{{ row.name }}</NuxtLink>
      <p class="text-shop-muted text-xs">{{ t("cart.dropdown.size", { ml: digits(row.line.sizeMl) }) }}</p>
      <p v-if="row.purchasable" class="text-shop-ink text-sm" data-slot="cart-line-price">
        <ShopPriceRow :unit-toman="row.price" :list-toman="row.listPriceToman" :percentage="row.promotionPercentage" with-currency />
      </p>
      <p v-if="row.priceChanged" data-slot="cart-price-changed" class="text-shop-ink text-xs font-medium underline decoration-dotted underline-offset-2">{{ t("cart.dropdown.priceChanged") }}</p>
      <p v-if="row.reason" data-slot="cart-line-reason" class="text-shop-destructive text-xs font-medium">{{ t(`cart.dropdown.reason.${row.reason}`) }}</p>
      <p v-if="showLineSubtotal && row.purchasable" data-slot="cart-line-subtotal" class="text-shop-ink text-sm font-semibold">{{ money(row.price * row.line.quantity) }}</p>
    </div>

    <button
      v-if="!row.purchasable"
      type="button"
      data-slot="cart-remove"
      :aria-label="t('cart.dropdown.remove', { name: row.name })"
      class="text-shop-ink hover:bg-shop-soft focus-visible:ring-shop-ring grid size-9 shrink-0 cursor-pointer place-items-center rounded-full outline-none focus-visible:ring-2"
      @click="cart.remove(key)"
    >
      <IconTrash aria-hidden="true" class="size-4" />
    </button>
    <div v-else data-slot="cart-stepper" class="flex shrink-0 flex-col items-center gap-1">
      <div class="border-shop-line flex items-center gap-1 rounded-full border p-0.5">
        <button
          type="button"
          data-slot="cart-decrement"
          :aria-label="row.line.quantity === 1 ? t('cart.dropdown.remove', { name: row.name }) : t('cart.dropdown.decrease', { name: row.name })"
          class="hover:bg-shop-soft focus-visible:ring-shop-ring grid size-7 cursor-pointer place-items-center rounded-full outline-none focus-visible:ring-2"
          @click="cart.decrement(key)"
        >
          <IconTrash v-if="row.line.quantity === 1" aria-hidden="true" class="size-4" />
          <IconMinus v-else aria-hidden="true" class="size-4" />
        </button>
        <span data-slot="cart-quantity" class="min-w-5 text-center text-sm font-medium" :aria-label="t('cart.dropdown.quantity', { count: digits(row.line.quantity) })">{{ digits(row.line.quantity) }}</span>
        <button
          type="button"
          data-slot="cart-increment"
          :disabled="row.line.quantity >= CART_MAX_QUANTITY"
          :aria-label="t('cart.dropdown.increase', { name: row.name })"
          class="hover:bg-shop-soft focus-visible:ring-shop-ring grid size-7 cursor-pointer place-items-center rounded-full outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-40"
          @click="cart.increment(key)"
        >
          <IconPlus aria-hidden="true" class="size-4" />
        </button>
      </div>
      <p v-if="row.line.quantity >= CART_MAX_QUANTITY" data-slot="cart-max-hint" class="text-shop-muted text-[11px]">{{ t("cart.dropdown.maxHint") }}</p>
    </div>
  </li>
</template>
