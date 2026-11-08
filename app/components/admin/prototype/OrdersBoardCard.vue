<script setup lang="ts">
// PROTOTYPE (throwaway, branch prototype/admin-orders-board): one order card. Its body depends on the state:
// the work-queue states (Paid, Processing) show what to pack and the next action; Shipped shows tracking;
// Pending payment shows the deadline; Delivered, Cancelled, Expired and Refunded stay short. The card's top bar
// is the drag handle (round 3: the rest of the card swipes the carousel and the number opens the order); the
// preview is a tilted copy of the whole card; the action button is the non-drag way to move the card.
import { draggable } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { setCustomNativeDragPreview } from "@atlaskit/pragmatic-drag-and-drop/element/set-custom-native-drag-preview";
import { ArrowLeft, ArrowRight, CircleAlert, Clock, Gift, GripHorizontal, Lock, MapPin, Package, Truck } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import type { OrderState } from "~~/shared/constants/database-enums";
import type { OrderRowFlag } from "~~/shared/schemas/admin-orders";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { formatToman } from "~~/shared/utils/mega-menu";
import { NEXT_STATE, type BoardOrder } from "./orders-board-mock";

const props = defineProps<{ order: BoardOrder; canFulfill: boolean; highlighted: boolean }>();
const emit = defineEmits<{ open: []; move: [] }>();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const fa = computed(() => digits.value === "fa");
const L = (faText: string, enText: string) => (fa.value ? faText : enText);
const n = (value: number) => toLocaleDigits(String(value), digits.value);
const camel = (value: string) => value.replace(/[-_]([a-z])/g, (_, letter: string) => letter.toUpperCase());

const state = computed(() => props.order.state);
const next = computed(() => NEXT_STATE[state.value]);
const locked = computed(() => props.order.flags.includes("cancellation-requested") && (state.value === "paid" || state.value === "processing"));
const movable = computed(() => props.canFulfill && next.value !== undefined && !locked.value);
const refundPending = computed(() => props.order.flags.includes("refund-pending"));
const refundDetailsNeeded = computed(() => props.order.flags.includes("refund-details-needed"));
const compact = computed(() => ["delivered", "expired", "refunded"].includes(state.value) || (state.value === "cancelled" && !refundPending.value && !refundDetailsNeeded.value));

const total = computed(() => t("admin.orders.amount", { amount: formatToman(props.order.payableTotalToman, digits.value) }));
const number = computed(() => n(props.order.orderNumber));
const payment = computed(() => {
  const [first, second] = props.order.paymentSources;
  return first ? t(`admin.orders.payment.${second ? "walletBank" : first}`) : "";
});

// "3 hours ago" in the admin's language (Persian digits in fa).
const rtf = computed(() => new Intl.RelativeTimeFormat(fa.value ? "fa" : "en", { numeric: "auto", style: "short" }));
function ago(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (Math.abs(minutes) < 60) return rtf.value.format(-minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 48) return rtf.value.format(-hours, "hour");
  return rtf.value.format(-Math.round(hours / 24), "day");
}
const SINCE: Record<OrderState, [string, string]> = {
  pending_payment: ["ثبت", "Placed"],
  paid: ["پرداخت", "Paid"],
  processing: ["پردازش", "Processing"],
  shipped: ["ارسال", "Shipped"],
  delivered: ["تحویل", "Delivered"],
  cancelled: ["لغو", "Cancelled"],
  expired: ["انقضا", "Expired"],
  refunded: ["بازپرداخت", "Refunded"],
};
const since = computed(() => `${L(...SINCE[state.value])} ${ago(props.order.stateSince)}`);
const hoursWaiting = computed(() => (Date.now() - new Date(props.order.stateSince).getTime()) / 3600000);
const late = computed(() => (state.value === "paid" && hoursWaiting.value > 24) || (state.value === "processing" && hoursWaiting.value > 48));

// Pending payment: minutes left of the payment window (shown as a draining bar).
const deadline = computed(() => {
  if (!props.order.paymentDeadline) return null;
  const left = (new Date(props.order.paymentDeadline).getTime() - Date.now()) / 60000;
  return { left: Math.max(0, Math.round(left)), overdue: left <= 0, ratio: Math.min(1, Math.max(0, left / 20)) };
});

const CHIP: Partial<Record<OrderRowFlag, string>> = {
  "gift-wrap": "bg-status-processing text-status-processing-foreground",
  "delivery-corrected": "bg-status-shipped text-status-shipped-foreground",
  "payment-under-review": "bg-status-pending text-status-pending-foreground",
  "cancellation-requested": "bg-status-cancelled text-status-cancelled-foreground",
};
// The lock note already says a cancellation request is waiting, so its chip is not repeated.
const chips = computed(() => props.order.flags.filter((flag) => CHIP[flag] && !(flag === "cancellation-requested" && locked.value)));

const ACTION: Partial<Record<OrderState, [string, string]>> = {
  processing: ["شروع پردازش", "Start processing"],
  shipped: ["ثبت ارسال", "Mark shipped"],
  delivered: ["ثبت تحویل", "Mark delivered"],
};
const actionLabel = computed(() => (next.value && ACTION[next.value] ? L(...ACTION[next.value]!) : ""));
const visibleLines = computed(() => props.order.lines.slice(0, 3));
const moreLines = computed(() => props.order.lines.length - visibleLines.value.length);

// --- drag ----------------------------------------------------------------------------------------
const root = ref<HTMLElement | null>(null);
const handle = ref<HTMLElement | null>(null);
const dragging = ref(false);
let cleanup: (() => void) | undefined;
function register() {
  cleanup?.();
  cleanup = undefined;
  if (!root.value || !handle.value || !movable.value) return;
  const card = root.value;
  // Only the top bar is draggable; the preview still shows the whole card.
  cleanup = draggable({
    element: handle.value,
    getInitialData: () => ({ kind: "order-card", id: props.order.id, state: props.order.state }),
    // The picked-up card is a tilted, lifted copy; the card itself stays behind as a dashed slot.
    onGenerateDragPreview: ({ nativeSetDragImage, location }) => {
      const rect = card.getBoundingClientRect();
      const pad = 24;
      setCustomNativeDragPreview({
        nativeSetDragImage,
        getOffset: () => ({ x: location.current.input.clientX - rect.left + pad, y: location.current.input.clientY - rect.top + pad }),
        render: ({ container }) => {
          const frame = document.createElement("div");
          frame.style.padding = `${pad}px`;
          const clone = card.cloneNode(true) as HTMLElement;
          clone.style.width = `${rect.width}px`;
          clone.style.transform = `rotate(${fa.value ? -3 : 3}deg)`;
          clone.style.boxShadow = "0 18px 40px -12px rgb(0 0 0 / 0.45)";
          frame.appendChild(clone);
          container.appendChild(frame);
        },
      });
    },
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
    :data-state="order.state"
    class="bg-card text-card-foreground relative rounded-xl border transition-[border-color,box-shadow,opacity] select-none"
    :class="[
      dragging ? 'border-foreground/25 bg-transparent border-dashed shadow-none' : 'shadow-xs',
      highlighted ? 'ring-primary ring-2' : '',
      movable ? 'hover:border-foreground/20 hover:shadow-md' : '',
      state === 'expired' ? 'opacity-70' : '',
    ]"
  >
    <div :class="dragging ? 'invisible' : ''">
      <!-- Short card: Delivered, Expired, Refunded, Cancelled without a refund to make -->
      <div v-if="compact" class="grid gap-1 px-3.5 py-3">
        <div class="flex items-baseline gap-2">
          <a :href="`/admin/orders/${order.id}`" draggable="false" class="text-sm font-semibold tabular-nums after:absolute after:inset-0 after:content-['']" @click="open">#{{ number }}</a>
          <span class="text-muted-foreground ms-auto text-sm font-medium whitespace-nowrap tabular-nums">{{ total }}</span>
        </div>
        <div class="text-muted-foreground flex items-center gap-1.5 text-xs">
          <span class="truncate">{{ order.purchaserName }}</span>
          <span aria-hidden="true">·</span>
          <span class="whitespace-nowrap">{{ since }}</span>
          <Gift v-if="order.flags.includes('gift-wrap') && state === 'delivered'" class="ms-auto size-3.5 shrink-0" :aria-label="t('admin.orders.flags.giftWrap')" />
        </div>
        <p v-if="state === 'refunded'" class="text-status-refunded-foreground text-xs font-medium">
          {{ order.refundMethod === "wallet" ? L("به کیف پول", "To wallet") : L("انتقال بانکی", "Bank transfer") }}
        </p>
      </div>

      <!-- Full card -->
      <div v-else>
        <!-- Top bar: how long in this state and the flags; on a movable card it is the drag handle. -->
        <div
          ref="handle"
          :data-drag-handle="movable ? '' : undefined"
          class="relative z-10 flex flex-wrap items-center gap-1.5 rounded-t-xl border-b px-3.5 py-2"
          :class="movable ? 'bg-muted/50 hover:bg-muted cursor-grab active:cursor-grabbing transition-colors' : 'bg-muted/25'"
          :title="movable ? L('برای جابه‌جایی بکشید', 'Drag to move') : undefined"
        >
          <GripHorizontal v-if="movable" class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
          <span class="text-muted-foreground text-xs whitespace-nowrap">{{ since }}</span>
          <span class="ms-auto flex flex-wrap justify-end gap-1">
            <span v-if="late" class="bg-status-pending text-status-pending-foreground inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] font-medium">
              <Clock class="size-3" aria-hidden="true" />{{ L("معطل مانده", "Waiting long") }}
            </span>
            <span v-for="flag in chips" :key="flag" class="inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] font-medium" :class="CHIP[flag]">
              <Gift v-if="flag === 'gift-wrap'" class="size-3" aria-hidden="true" />{{ t(`admin.orders.flags.${camel(flag)}`) }}
            </span>
          </span>
        </div>

      <div class="grid gap-3 p-3.5">
        <div class="grid gap-0.5">
          <a :href="`/admin/orders/${order.id}`" draggable="false" class="text-[15px] font-semibold tabular-nums after:absolute after:inset-0 after:content-['']" @click="open">{{ L("سفارش", "Order") }} {{ number }}</a>
          <p class="text-muted-foreground truncate text-[13px]">{{ order.purchaserName }}</p>
        </div>

        <!-- Pending payment: the payment window -->
        <div v-if="state === 'pending_payment' && deadline" class="grid gap-1.5">
          <div class="flex items-center justify-between text-xs">
            <span class="text-muted-foreground">{{ L("مهلت پرداخت", "Payment window") }}</span>
            <span v-if="deadline.overdue" class="text-status-cancelled-foreground font-medium">{{ L("تمام شد؛ در بررسی بعدی منقضی می‌شود", "Passed; expires on the next check") }}</span>
            <span v-else class="font-medium tabular-nums">{{ L(`${n(deadline.left)} دقیقه مانده`, `${deadline.left} min left`) }}</span>
          </div>
          <div class="bg-muted h-1.5 overflow-hidden rounded-full">
            <div class="bg-status-pending-foreground h-full rounded-full" :style="{ width: `${deadline.ratio * 100}%` }" />
          </div>
        </div>

        <!-- Paid / Processing: what to pack -->
        <ul v-if="state === 'paid' || state === 'processing'" class="grid gap-2" :aria-label="L('اقلام', 'Items')">
          <li v-for="(line, index) in visibleLines" :key="index" class="flex items-center gap-2.5">
            <img v-if="line.image" :src="line.image" alt="" class="bg-muted size-9 shrink-0 rounded-md object-cover" />
            <div v-else class="bg-muted text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-md"><Package class="size-4" aria-hidden="true" /></div>
            <div class="grid min-w-0 flex-1">
              <span class="truncate text-[13px] font-medium" dir="auto">{{ line.name }}</span>
              <span class="text-muted-foreground text-xs">{{ L(`${n(line.sizeMl)} میل`, `${line.sizeMl} ml`) }}</span>
            </div>
            <span dir="ltr" class="bg-muted rounded-md px-1.5 text-xs font-semibold tabular-nums">×{{ n(line.quantity) }}</span>
          </li>
          <li v-if="moreLines > 0" class="text-muted-foreground ps-11 text-xs">{{ L(`و ${n(moreLines)} قلم دیگر`, `and ${moreLines} more`) }}</li>
        </ul>

        <!-- Processing / Shipped: where it goes; Shipped: tracking -->
        <div v-if="state === 'processing' || state === 'shipped'" class="grid gap-1.5 text-xs">
          <span class="flex items-center gap-1.5">
            <MapPin class="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
            <span class="truncate">{{ order.recipientName }} · {{ order.city }}، {{ order.province }}</span>
          </span>
          <span v-if="state === 'shipped'" class="flex items-center gap-1.5">
            <Truck class="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
            <code v-if="order.trackingCode" dir="ltr" class="bg-muted rounded px-1.5 py-0.5 font-mono text-[12px]">{{ order.trackingCode }}</code>
            <span v-else class="text-muted-foreground">{{ L("بدون کد رهگیری", "No tracking code") }}</span>
          </span>
        </div>

        <!-- Cancelled: the refund still to make -->
        <div v-if="refundPending" class="bg-status-refunded/60 text-status-refunded-foreground grid gap-0.5 rounded-lg px-3 py-2">
          <span class="text-xs">{{ L("بازپرداخت در انتظار", "Refund pending") }}</span>
          <span class="text-sm font-semibold tabular-nums">{{ total }}</span>
        </div>
        <div v-else-if="refundDetailsNeeded" class="bg-muted text-muted-foreground flex items-start gap-2 rounded-lg px-3 py-2 text-xs">
          <CircleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {{ L("منتظر شماره کارت یا شبای مشتری", "Waiting for the shopper's card or IBAN") }}
        </div>

        <div v-if="!refundPending" class="text-muted-foreground flex items-center gap-2 text-xs">
          <span>{{ L(`${n(order.itemCount)} قلم`, `${order.itemCount} items`) }}</span>
          <template v-if="payment"><span aria-hidden="true">·</span><span>{{ payment }}</span></template>
          <span class="text-foreground ms-auto text-sm font-semibold tabular-nums">{{ total }}</span>
        </div>

        <!-- The next step -->
        <div v-if="locked" class="bg-status-cancelled/60 text-status-cancelled-foreground flex items-start gap-2 rounded-lg px-3 py-2 text-xs">
          <Lock class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span class="flex-1">{{ L("درخواست لغو در انتظار است. اول آن را بررسی کنید.", "A cancellation request is waiting. Decide it first.") }}</span>
        </div>
        <!-- Only the Needs action step (Start processing) is filled; later steps are quieter. -->
        <Button v-if="movable" type="button" size="sm" :variant="state === 'paid' ? 'default' : 'secondary'" class="relative z-10 w-full justify-between" @click="emit('move')">
          {{ actionLabel }}
          <ArrowLeft v-if="fa" aria-hidden="true" /><ArrowRight v-else aria-hidden="true" />
        </Button>
        <Button v-else-if="locked && canFulfill" type="button" size="sm" variant="outline" class="relative z-10 w-full" @click="emit('open')">{{ L("بررسی درخواست", "Open request") }}</Button>
        <Button v-else-if="refundPending" type="button" size="sm" class="relative z-10 w-full" @click="emit('open')">{{ L("انجام بازپرداخت", "Complete the refund") }}</Button>
      </div>
      </div>
    </div>
  </article>
</template>
