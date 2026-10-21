<script setup lang="ts">
import { IconMinus, IconPlus, IconTrash } from "@tabler/icons-vue";
import type { CartLine } from "~~/shared/utils/cart";
import { CART_MAX_QUANTITY } from "~~/shared/utils/cart";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { formatToman } from "~~/shared/utils/mega-menu";
import { useCartStore } from "~/stores/cart";

// The cart as the header dropdown and the phone drawer show it (shop-page spec "Header cart dropdown
// content"): bottle count, one row per line, the estimated subtotal of purchasable lines, and a
// reserved `footer` slot for the cart and checkout efforts (no discount, delivery, total or checkout
// control here). Lines that can no longer be bought stay visible, dimmed, with a reason and a trash.
// The shown price is the current one from the availability check; the stored price is never rewritten.
defineSlots<{ footer?: () => unknown }>();

const { t, locale } = useI18n();
const cart = useCartStore();
const check = useCartCheck();
const routes = useShopRoutes();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const digits = (n: number) => toLocaleDigits(String(n), lang.value);
const money = (amount: number) => t("cart.dropdown.price", { price: formatToman(amount, lang.value) });
const nameOf = (line: CartLine) => line.name[lang.value] || line.name.fa || line.name.en;

const REASON = { unavailable: "unavailable", archived: "archived", size_disabled: "sizeDisabled" } as const;
const rows = computed(() =>
  cart.lines.map((line) => {
    const result = check.byKey.value.get(`${line.perfumeId}:${line.sizeMl}`);
    const status = result?.status ?? "ok";
    const purchasable = status === "ok";
    const current = result?.priceToman ?? line.unitPriceToman;
    return {
      line,
      name: nameOf(line),
      purchasable,
      reason: purchasable ? null : REASON[status as keyof typeof REASON],
      price: current,
      priceChanged: purchasable && result?.priceToman != null && result.priceToman !== line.unitPriceToman,
    };
  }),
);
const subtotal = computed(() => rows.value.reduce((sum, row) => (row.purchasable ? sum + row.price * row.line.quantity : sum), 0));
const key = (line: CartLine) => ({ perfumeId: line.perfumeId, sizeMl: line.sizeMl });
</script>

<template>
  <div data-slot="cart-content" class="flex min-h-0 flex-col gap-4">
    <p data-slot="cart-count" class="text-shop-muted text-sm">{{ t("cart.dropdown.count", { count: digits(cart.totalBottles) }, cart.totalBottles) }}</p>

    <p v-if="check.failed.value" data-slot="cart-check-failed" class="text-shop-muted text-xs">
      {{ t("cart.dropdown.checkFailed") }}
      <button type="button" class="text-shop-ink focus-visible:ring-shop-ring rounded-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-2" @click="check.retry()">{{ t("cart.dropdown.retry") }}</button>
    </p>

    <ul data-slot="cart-lines" class="-mx-2 flex max-h-[min(50dvh,24rem)] flex-col gap-3 overflow-y-auto px-2 py-1">
      <li
        v-for="row in rows"
        :key="`${row.line.perfumeId}:${row.line.sizeMl}`"
        data-slot="cart-line"
        :data-purchasable="row.purchasable ? 'true' : 'false'"
        class="flex items-start gap-3"
      >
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
          <p class="text-sm" :class="row.purchasable ? 'text-shop-ink' : 'text-shop-muted'" data-slot="cart-line-price">{{ money(row.price) }}</p>
          <p v-if="row.priceChanged" data-slot="cart-price-changed" class="text-shop-ink text-xs font-medium underline decoration-dotted underline-offset-2">{{ t("cart.dropdown.priceChanged") }}</p>
          <p v-if="row.reason" data-slot="cart-line-reason" class="text-shop-destructive text-xs font-medium">{{ t(`cart.dropdown.reason.${row.reason}`) }}</p>
        </div>

        <button
          v-if="!row.purchasable"
          type="button"
          data-slot="cart-remove"
          :aria-label="t('cart.dropdown.remove', { name: row.name })"
          class="text-shop-ink hover:bg-shop-soft focus-visible:ring-shop-ring grid size-9 shrink-0 cursor-pointer place-items-center rounded-full outline-none focus-visible:ring-2"
          @click="cart.remove(key(row.line))"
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
              @click="cart.decrement(key(row.line))"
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
              @click="cart.increment(key(row.line))"
            >
              <IconPlus aria-hidden="true" class="size-4" />
            </button>
          </div>
          <p v-if="row.line.quantity >= CART_MAX_QUANTITY" data-slot="cart-max-hint" class="text-shop-muted text-[11px]">{{ t("cart.dropdown.maxHint") }}</p>
        </div>
      </li>
    </ul>

    <div class="border-shop-line flex items-center justify-between border-t pt-3 text-sm">
      <span class="text-shop-muted">{{ t("cart.dropdown.subtotal") }}</span>
      <span data-slot="cart-subtotal" class="text-shop-ink font-semibold">{{ money(subtotal) }}</span>
    </div>

    <div v-if="$slots.footer" data-slot="cart-footer"><slot name="footer" /></div>
  </div>
</template>
