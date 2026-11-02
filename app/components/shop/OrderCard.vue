<script setup lang="ts">
import ShopPriceRow from "~/components/shop/ShopPriceRow.vue";
// One order in the list (Figma `Order card` 127:405, resolved by the Orders effort; profile spec "Orders
// list"): the state badge, "Order ۱۰۰۰۰۷" and the placement date, the first three line tiles (photo,
// name, "50 ml · 2", line subtotal; no brand) then "+N more items", the payable total, the payment label
// and "Pay by {time}" while pending. The whole card is one link to the order dialog and has no actions.
import type { OrderState } from "~~/shared/constants/database-enums";
import type { OrderListItem } from "~~/shared/schemas/profile-orders";
import { formatDate, formatTime } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { formatToman } from "~~/shared/utils/mega-menu";
import { paymentLabelKey, stateQuery } from "~~/shared/utils/profile-orders";

const props = defineProps<{ order: OrderListItem; filter: OrderState | null }>();
const { t, locale } = useI18n();
const routes = useShopRoutes();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const digits = (n: number) => toLocaleDigits(String(n), lang.value);
const amount = (toman: number) => t("profile.orders.card.price", { amount: formatToman(toman, lang.value) });
const nameOf = (line: OrderListItem["items"][number]) => (lang.value === "en" ? line.perfumeNameEn : line.perfumeNameFa) || line.perfumeNameFa;
const to = computed(() => ({ path: routes.order(props.order.id), query: stateQuery(props.filter) }));
const number = computed(() => t("profile.orders.card.order", { number: digits(props.order.orderNumber) }));
</script>

<template>
  <li data-slot="order-card" :data-state="order.state" :data-order-id="order.id" class="bg-shop-surface border-shop-line rounded-shop-panel focus-within:ring-shop-ring relative border p-5 focus-within:ring-2">
    <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <OrderStatusBadge :state="order.state" />
        <h2 class="text-shop-ink text-sm font-medium">
          <NuxtLink :to="to" data-slot="order-link" class="rounded-sm outline-none after:absolute after:inset-0 after:content-['']">{{ number }}</NuxtLink>
        </h2>
        <time data-slot="order-date" :datetime="order.createdAt" class="text-shop-muted text-xs">{{ formatDate(order.createdAt, lang) }}</time>
      </div>
      <div class="flex flex-col items-end text-end">
        <span data-slot="order-payment" class="text-shop-muted text-xs">{{ t(`profile.orders.payment.${paymentLabelKey(order.paymentLabel)}`) }}</span>
        <span data-slot="order-total" class="text-shop-ink text-sm font-medium">{{ amount(order.payableTotalToman) }}</span>
        <span v-if="order.payBy" data-slot="order-pay-by" class="text-shop-muted text-xs">{{ t("profile.orders.card.payBy", { time: formatTime(order.payBy, lang) }) }}</span>
      </div>
    </div>
    <ul class="mt-4 flex flex-wrap items-stretch gap-3" :aria-label="number">
      <li v-for="(line, index) in order.items" :key="index" data-slot="order-tile" class="border-shop-line flex min-w-0 items-center gap-3 rounded-2xl border p-2 pe-4">
        <span class="bg-shop-soft block h-14 w-12 shrink-0 overflow-hidden rounded-xl">
          <NuxtImg v-if="line.imageUrl" :src="line.imageUrl" alt="" :width="48" :height="56" loading="lazy" sizes="48px" class="size-full object-cover" />
        </span>
        <span class="flex min-w-0 flex-col">
          <span class="text-shop-ink truncate text-sm font-medium">{{ nameOf(line) }}</span>
          <span class="text-shop-muted text-xs">{{ t("profile.orders.card.itemMeta", { ml: digits(line.sizeMl), count: digits(line.quantity) }) }}</span>
          <span data-slot="order-tile-price" class="text-shop-ink text-xs"><ShopPriceRow :unit-toman="line.lineSubtotalToman" :list-toman="line.listSubtotalToman" :percentage="line.promotionPercentage" with-currency /></span>
        </span>
      </li>
      <li v-if="order.moreItems > 0" data-slot="order-more" class="text-shop-muted self-center text-sm">{{ t("profile.orders.card.moreItems", { count: digits(order.moreItems) }) }}</li>
    </ul>
  </li>
</template>
