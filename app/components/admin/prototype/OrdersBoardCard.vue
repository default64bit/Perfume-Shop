<script setup lang="ts">
// PROTOTYPE (throwaway, branch prototype/admin-orders-board): one order card on the Board, in three looks.
// The whole card is the drag source; the order number is a stretched link, so a click opens the order and a
// drag moves it. The Move button sits above the link.
import { draggable } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { ArrowLeft, ArrowRight, CircleX, EllipsisVertical, Gift, Lock, MapPin, ShieldAlert, Undo2 } from "@lucide/vue";
import type { Component } from "vue";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import AdminOrderFlagBadges from "~/components/admin/AdminOrderFlagBadges.vue";
import type { PrototypeBoardVariant } from "~/composables/admin/usePrototypeBoardVariant";
import type { AdminOrderListItem, OrderRowFlag } from "~~/shared/schemas/admin-orders";
import { formatDateTime } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { formatToman } from "~~/shared/utils/mega-menu";
import { NEXT_STATE } from "./orders-board-mock";

const props = defineProps<{ order: AdminOrderListItem; variant: PrototypeBoardVariant; canFulfill: boolean; highlighted: boolean }>();
const emit = defineEmits<{ open: []; move: [] }>();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const fa = computed(() => digits.value === "fa");
const camel = (value: string) => value.replace(/[-_]([a-z])/g, (_, letter: string) => letter.toUpperCase());

const next = computed(() => NEXT_STATE[props.order.state]);
const locked = computed(() => props.order.flags.includes("cancellation-requested") && next.value !== undefined && next.value !== "delivered");
const movable = computed(() => props.canFulfill && next.value !== undefined && !locked.value);
const nextLabel = computed(() => (next.value ? t(`admin.orders.states.${camel(next.value)}`) : ""));
const moveText = computed(() => (fa.value ? `انتقال به ${nextLabel.value}` : `Move to ${nextLabel.value}`));
const lockText = computed(() => (fa.value ? "درخواست لغو در انتظار است. اول آن را بررسی کنید." : "A cancellation request is waiting. Decide it first."));

const number = computed(() => toLocaleDigits(String(props.order.orderNumber), digits.value));
const total = computed(() => t("admin.orders.amount", { amount: formatToman(props.order.payableTotalToman, digits.value) }));
const items = computed(() => (fa.value ? `${toLocaleDigits(String(props.order.itemCount), "fa")} قلم` : `${props.order.itemCount} ${props.order.itemCount === 1 ? "item" : "items"}`));
const placed = computed(() => formatDateTime(props.order.createdAt, digits.value));
const payment = computed(() => {
  const [first, second] = props.order.paymentSources;
  return first ? t(`admin.orders.payment.${second ? "walletBank" : first}`) : "—";
});
const FLAG_ICON: Record<OrderRowFlag, Component> = {
  "cancellation-requested": CircleX,
  "payment-under-review": ShieldAlert,
  "refund-pending": Undo2,
  "refund-details-needed": Undo2,
  "delivery-corrected": MapPin,
  "gift-wrap": Gift,
};
const STRIPE: Record<string, string> = {
  pending_payment: "border-s-status-pending-foreground",
  paid: "border-s-status-paid-foreground",
  processing: "border-s-status-processing-foreground",
  shipped: "border-s-status-shipped-foreground",
  delivered: "border-s-status-delivered-foreground",
  cancelled: "border-s-status-cancelled-foreground",
  expired: "border-s-status-expired-foreground",
  refunded: "border-s-status-refunded-foreground",
};

const root = ref<HTMLElement | null>(null);
const dragging = ref(false);
let cleanup: (() => void) | undefined;
function register() {
  cleanup?.();
  cleanup = undefined;
  if (!root.value || !movable.value) return;
  cleanup = draggable({
    element: root.value,
    getInitialData: () => ({ kind: "order-card", id: props.order.id, state: props.order.state }),
    onDragStart: () => (dragging.value = true),
    onDrop: () => (dragging.value = false),
  });
}
onMounted(() => watch(movable, register, { immediate: true, flush: "post" }));
onBeforeUnmount(() => cleanup?.());

const open = (event: MouseEvent) => {
  event.preventDefault();
  emit("open");
};
</script>

<template>
  <article
    ref="root"
    data-board-card
    :data-order-id="order.id"
    class="bg-card text-card-foreground relative rounded-lg border shadow-xs transition select-none"
    :class="[
      dragging ? 'opacity-40' : '',
      highlighted ? 'ring-primary ring-2' : '',
      movable ? 'cursor-grab active:cursor-grabbing hover:border-foreground/30' : '',
      variant === 'C' ? ['border-s-4', STRIPE[order.state]] : '',
    ]"
  >
    <!-- A: compact -->
    <div v-if="variant === 'A'" class="grid gap-1 p-2.5 text-sm">
      <div class="flex items-center gap-2">
        <a :href="`/admin/orders/${order.id}`" draggable="false" class="font-medium tabular-nums after:absolute after:inset-0 after:content-['']" @click="open">#{{ number }}</a>
        <Lock v-if="locked" class="text-muted-foreground size-3.5" :aria-label="lockText"><title>{{ lockText }}</title></Lock>
        <span class="ms-auto font-medium whitespace-nowrap tabular-nums">{{ total }}</span>
      </div>
      <div class="text-muted-foreground flex items-center gap-1.5 text-xs">
        <span class="truncate">{{ order.purchaserName }}</span>
        <span aria-hidden="true">·</span>
        <span class="whitespace-nowrap">{{ items }}</span>
        <span class="ms-auto flex items-center gap-1">
          <component :is="FLAG_ICON[flag]" v-for="flag in order.flags" :key="flag" class="size-3.5" :aria-label="t(`admin.orders.flags.${camel(flag)}`)"><title>{{ t(`admin.orders.flags.${camel(flag)}`) }}</title></component>
        </span>
        <DropdownMenu v-if="movable">
          <DropdownMenuTrigger as-child>
            <Button type="button" variant="ghost" size="icon-sm" class="relative z-10 -my-1 size-6" :aria-label="moveText"><EllipsisVertical /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem @select="emit('move')">{{ moveText }}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>

    <!-- B: detailed -->
    <div v-else-if="variant === 'B'" class="grid gap-2 p-3 text-sm">
      <div class="flex items-baseline gap-2">
        <a :href="`/admin/orders/${order.id}`" draggable="false" class="text-base font-semibold tabular-nums after:absolute after:inset-0 after:content-['']" @click="open">{{ fa ? "سفارش" : "Order" }} {{ number }}</a>
        <time :datetime="order.createdAt" class="text-muted-foreground ms-auto text-xs whitespace-nowrap">{{ placed }}</time>
      </div>
      <div class="flex items-center gap-2">
        <span class="truncate font-medium">{{ order.purchaserName }}</span>
        <Badge v-if="order.purchaserDisabled" variant="secondary">{{ t("admin.orders.disabled") }}</Badge>
      </div>
      <div class="text-muted-foreground flex items-center gap-1.5 text-xs">
        <span>{{ items }}</span><span aria-hidden="true">·</span><span>{{ payment }}</span>
        <span class="text-foreground ms-auto text-sm font-semibold whitespace-nowrap tabular-nums">{{ total }}</span>
      </div>
      <AdminOrderFlagBadges v-if="order.flags.length" :flags="order.flags" />
      <p v-if="locked && canFulfill" class="text-muted-foreground flex items-center gap-1.5 text-xs"><Lock class="size-3.5 shrink-0" aria-hidden="true" />{{ lockText }}</p>
      <Button v-if="movable" type="button" variant="outline" size="sm" class="relative z-10 justify-between" @click="emit('move')">
        {{ moveText }}
        <ArrowLeft v-if="fa" aria-hidden="true" /><ArrowRight v-else aria-hidden="true" />
      </Button>
    </div>

    <!-- C: stripe -->
    <div v-else class="flex items-start gap-2 px-3 py-2 text-sm">
      <div class="grid min-w-0 flex-1 gap-0.5">
        <div class="flex items-center gap-1.5">
          <a :href="`/admin/orders/${order.id}`" draggable="false" class="font-semibold tabular-nums after:absolute after:inset-0 after:content-['']" @click="open">{{ number }}</a>
          <Lock v-if="locked" class="text-muted-foreground size-3.5" :aria-label="lockText"><title>{{ lockText }}</title></Lock>
          <Gift v-if="order.flags.includes('gift-wrap')" class="text-status-processing-foreground size-3.5" :aria-label="t('admin.orders.flags.giftWrap')" />
        </div>
        <span class="truncate">{{ order.purchaserName }}</span>
        <span class="text-muted-foreground text-xs">{{ placed }}</span>
        <span v-for="flag in order.flags.filter((f) => f !== 'gift-wrap')" :key="flag" class="text-status-cancelled-foreground text-xs font-medium">{{ t(`admin.orders.flags.${camel(flag)}`) }}</span>
      </div>
      <div class="flex flex-col items-end gap-1">
        <span class="font-semibold whitespace-nowrap tabular-nums">{{ total }}</span>
        <span class="text-muted-foreground text-xs">{{ items }}</span>
        <DropdownMenu v-if="movable">
          <DropdownMenuTrigger as-child>
            <Button type="button" variant="ghost" size="icon-sm" class="relative z-10 size-6" :aria-label="moveText"><EllipsisVertical /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel class="text-muted-foreground text-xs">{{ fa ? "انتقال" : "Move" }}</DropdownMenuLabel>
            <DropdownMenuItem @select="emit('move')">{{ nextLabel }}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  </article>
</template>
