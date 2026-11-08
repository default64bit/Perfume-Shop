<script setup lang="ts">
// One order card on the Orders Board (admin-orders spec "Board view"). Its body follows the state: the lines to
// pack on Paid and Processing, the destination on Processing and Shipped, tracking on Shipped, the payment window
// on Pending payment, the refund on Cancelled; Delivered, Expired, Refunded and plain Cancelled are two lines.
// The top bar is the drag handle of a movable card (anywhere else swipes the carousel); the order number is a link
// covering the card; the action button is the non-drag way to move it.
import { draggable } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { setCustomNativeDragPreview } from "@atlaskit/pragmatic-drag-and-drop/element/set-custom-native-drag-preview";
import { ArrowLeft, ArrowRight, CircleAlert, Clock, Gift, GripHorizontal, Lock, MapPin, Package, Truck } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import type { OrderState } from "~~/shared/constants/database-enums";
import type { AdminOrderBoardCard } from "~~/shared/schemas/admin-orders-board";
import type { OrderRowFlag } from "~~/shared/schemas/admin-orders";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { localizedPath } from "~~/shared/utils/locale-path";
import { formatToman } from "~~/shared/utils/mega-menu";
import { BOARD_NEXT_STATE, isBlockedByRequest, isMovable, isShortCard, isWaitingLong } from "~~/shared/utils/order-board";
import { provinceName } from "~~/shared/utils/provinces";
import { formatRelativeTime } from "~~/shared/utils/relative-time";
import { BOARD_CARD_KIND } from "./board-drag";

const props = defineProps<{ card: AdminOrderBoardCard; canFulfill: boolean; canReviewRequests: boolean; canIssueRefunds: boolean; highlighted: boolean; now: Date }>();
const emit = defineEmits<{ move: [card: AdminOrderBoardCard] }>();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const n = (value: number) => toLocaleDigits(String(value), digits.value);
const camel = (value: string) => value.replace(/[-_]([a-z])/g, (_, letter: string) => letter.toUpperCase());
const stateLabel = (state: OrderState) => t(`admin.orders.states.${camel(state)}`);

const state = computed(() => props.card.state);
const next = computed(() => BOARD_NEXT_STATE[state.value]);
const blocked = computed(() => isBlockedByRequest(props.card));
const movable = computed(() => isMovable(props.card, props.canFulfill));
const short = computed(() => isShortCard(props.card));
const refund = computed(() => (state.value === "cancelled" ? props.card.refund : undefined));
const late = computed(() => isWaitingLong(state.value, props.card.stateSince, props.now.getTime()));

const orderPath = computed(() => localizedPath(`/admin/orders/${props.card.id}`, digits.value));
const number = computed(() => n(props.card.orderNumber));
const total = computed(() => t("admin.orders.amount", { amount: formatToman(props.card.payableTotalToman, digits.value) }));
const since = computed(() => t(`admin.orders.board.since.${camel(state.value)}`, { time: formatRelativeTime(props.card.stateSince, props.now, digits.value) }));
const items = computed(() => t("admin.orders.board.items", { count: n(props.card.itemCount) }, props.card.itemCount));
const payment = computed(() => {
  const [first, second] = props.card.paymentSources;
  return first ? t(`admin.orders.payment.${second ? "walletBank" : first}`) : "";
});
const lineName = (line: { nameFa: string; nameEn: string }) => (digits.value === "fa" ? line.nameFa : line.nameEn);
// A line image that fails to load falls back to the placeholder tile.
const brokenImages = ref(new Set<number>());
const moreLines = computed(() => (props.card.lineCount ?? 0) - (props.card.lines?.length ?? 0));
const destination = computed(() => {
  const value = props.card.destination;
  if (!value) return "";
  const place = `${value.city}${digits.value === "fa" ? "، " : ", "}${provinceName(value.province, digits.value)}`;
  return value.recipientName ? `${value.recipientName} · ${place}` : place;
});

// Pending payment: minutes left of the payment window, shown as a draining bar over the 15-minute window.
const deadline = computed(() => {
  if (!props.card.paymentDeadline) return null;
  const left = (Date.parse(props.card.paymentDeadline) - props.now.getTime()) / 60_000;
  return { overdue: left <= 0, minutes: Math.max(1, Math.ceil(left)), ratio: Math.min(1, Math.max(0, left / 15)) };
});

// The flag chips of the top bar; the lock note already says a cancellation request is waiting.
const CHIP: Partial<Record<OrderRowFlag, string>> = {
  "gift-wrap": "bg-status-processing text-status-processing-foreground",
  "delivery-corrected": "bg-status-shipped text-status-shipped-foreground",
  "payment-under-review": "bg-status-pending text-status-pending-foreground",
  "cancellation-requested": "bg-status-cancelled text-status-cancelled-foreground",
};
const chips = computed(() => props.card.flags.filter((flag) => CHIP[flag] && !(flag === "cancellation-requested" && blocked.value)));

const ACTION = { processing: "startProcessing", shipped: "markShipped", delivered: "markDelivered" } as const;

// --- drag: the top bar is the handle; the pointer holds a tilted copy of the whole card -------------------------------
const root = ref<HTMLElement | null>(null);
const handle = ref<HTMLElement | null>(null);
const dragging = ref(false);
let cleanup: (() => void) | undefined;
function register() {
  cleanup?.();
  cleanup = undefined;
  if (!root.value || !handle.value || !movable.value) return;
  const card = root.value;
  cleanup = draggable({
    element: handle.value,
    getInitialData: () => ({ kind: BOARD_CARD_KIND, id: props.card.id, state: props.card.state }),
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
          clone.style.transform = `rotate(${digits.value === "fa" ? -3 : 3}deg)`;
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
</script>

<template>
  <article
    ref="root"
    data-slot="board-card"
    :data-order-id="card.id"
    :data-state="card.state"
    class="bg-card text-card-foreground relative rounded-xl border transition-[border-color,box-shadow] select-none"
    :class="[
      dragging ? 'border-foreground/25 border-dashed bg-transparent shadow-none' : 'shadow-xs',
      highlighted ? 'ring-primary ring-2' : '',
      movable ? 'hover:border-foreground/20 hover:shadow-md' : '',
      state === 'expired' ? 'opacity-70' : '',
    ]"
  >
    <div :class="dragging ? 'invisible' : ''">
      <!-- Two lines: Delivered, Expired, Refunded and a Cancelled order with no refund to complete. -->
      <div v-if="short" class="grid gap-1 px-3.5 py-3">
        <div class="flex items-baseline gap-2">
          <NuxtLink :to="orderPath" draggable="false" class="text-sm font-semibold tabular-nums after:absolute after:inset-0 after:rounded-xl after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring" data-slot="board-card-link">
            {{ t("admin.orders.board.orderTitle", { number }) }}
          </NuxtLink>
          <span class="text-muted-foreground ms-auto text-sm font-medium whitespace-nowrap tabular-nums">{{ total }}</span>
        </div>
        <div class="text-muted-foreground flex items-center gap-1.5 text-xs">
          <span class="truncate">{{ card.purchaserName }}</span>
          <span aria-hidden="true">·</span>
          <span class="whitespace-nowrap">{{ since }}</span>
          <Gift v-if="card.flags.includes('gift-wrap')" class="ms-auto size-3.5 shrink-0" :aria-label="t('admin.orders.flags.giftWrap')" />
        </div>
        <p v-if="state === 'refunded' && card.refund?.method" class="text-status-refunded-foreground text-xs font-medium">{{ t(`admin.orders.board.refundTo.${camel(card.refund.method)}`) }}</p>
      </div>

      <template v-else>
        <!-- Top bar: time in this state, Waiting long and the flags; on a movable card, the drag handle. -->
        <div
          ref="handle"
          data-slot="board-card-bar"
          :data-drag-handle="movable ? '' : undefined"
          class="relative z-10 flex flex-wrap items-center gap-1.5 rounded-t-xl border-b px-3.5 py-2"
          :class="movable ? 'bg-muted/50 hover:bg-muted cursor-grab transition-colors active:cursor-grabbing' : 'bg-muted/25'"
          :title="movable && next ? t('admin.orders.board.dragHandle', { number, state: stateLabel(next) }) : undefined"
        >
          <GripHorizontal v-if="movable" class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
          <span class="text-muted-foreground text-xs whitespace-nowrap">{{ since }}</span>
          <span class="ms-auto flex flex-wrap justify-end gap-1">
            <span v-if="late" data-slot="board-waiting-long" class="bg-status-pending text-status-pending-foreground inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] font-medium">
              <Clock class="size-3" aria-hidden="true" />{{ t("admin.orders.board.waitingLong") }}
            </span>
            <span v-for="flag in chips" :key="flag" :data-flag="flag" class="inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] font-medium" :class="CHIP[flag]">
              <Gift v-if="flag === 'gift-wrap'" class="size-3" aria-hidden="true" />{{ t(`admin.orders.flags.${camel(flag)}`) }}
            </span>
          </span>
        </div>

        <div class="grid gap-3 p-3.5">
          <div class="grid gap-0.5">
            <NuxtLink :to="orderPath" draggable="false" class="text-[15px] font-semibold tabular-nums after:absolute after:inset-0 after:rounded-xl after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring" data-slot="board-card-link">
              {{ t("admin.orders.board.orderTitle", { number }) }}
            </NuxtLink>
            <p class="text-muted-foreground truncate text-[13px]">{{ card.purchaserName }}</p>
          </div>

          <div v-if="state === 'pending_payment' && deadline" class="grid gap-1.5" data-slot="board-deadline">
            <div class="flex items-center justify-between gap-2 text-xs">
              <span class="text-muted-foreground">{{ t("admin.orders.board.paymentWindow") }}</span>
              <span v-if="deadline.overdue" class="text-status-cancelled-foreground text-end font-medium">{{ t("admin.orders.detail.nextStep.pendingOverdue") }}</span>
              <span v-else class="font-medium tabular-nums">{{ t("admin.orders.board.minutesLeft", { count: n(deadline.minutes) }) }}</span>
            </div>
            <div class="bg-muted h-1.5 overflow-hidden rounded-full">
              <div class="bg-status-pending-foreground h-full rounded-full" :style="{ width: `${deadline.ratio * 100}%` }" />
            </div>
          </div>

          <ul v-if="card.lines?.length" class="grid gap-2" :aria-label="t('admin.orders.board.lines')" data-slot="board-lines">
            <li v-for="(line, index) in card.lines" :key="index" class="flex items-center gap-2.5">
              <NuxtImg v-if="line.imageUrl && !brokenImages.has(index)" :src="line.imageUrl" alt="" :width="36" :height="36" loading="lazy" draggable="false" class="bg-muted size-9 shrink-0 rounded-md object-cover" @error="brokenImages = new Set([...brokenImages, index])" />
              <div v-else class="bg-muted text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-md"><Package class="size-4" aria-hidden="true" /></div>
              <div class="grid min-w-0 flex-1">
                <span class="truncate text-[13px] font-medium" dir="auto">{{ lineName(line) }}</span>
                <span class="text-muted-foreground text-xs">{{ t("admin.orders.board.size", { size: n(line.sizeMl) }) }}</span>
              </div>
              <span dir="ltr" class="bg-muted rounded-md px-1.5 text-xs font-semibold tabular-nums">×{{ n(line.quantity) }}</span>
            </li>
            <li v-if="moreLines > 0" class="text-muted-foreground ps-11 text-xs">{{ t("admin.orders.board.moreLines", { count: n(moreLines) }) }}</li>
          </ul>

          <div v-if="card.destination || state === 'shipped'" class="grid gap-1.5 text-xs">
            <span v-if="card.destination" class="flex items-center gap-1.5">
              <MapPin class="text-muted-foreground size-3.5 shrink-0" :aria-label="t('admin.orders.board.shipTo')" />
              <span class="truncate">{{ destination }}</span>
            </span>
            <span v-if="state === 'shipped'" class="flex items-center gap-1.5" data-slot="board-tracking">
              <Truck class="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
              <code v-if="card.trackingCode" dir="ltr" class="bg-muted rounded px-1.5 py-0.5 font-mono text-xs">{{ card.trackingCode }}</code>
              <span v-else class="text-muted-foreground">{{ t("admin.orders.board.noTracking") }}</span>
            </span>
          </div>

          <div v-if="refund && !refund.detailsNeeded" class="bg-status-refunded/60 text-status-refunded-foreground grid gap-0.5 rounded-lg px-3 py-2" data-slot="board-refund">
            <span class="text-xs">{{ t("admin.orders.board.refundPending") }}</span>
            <span class="text-sm font-semibold tabular-nums">{{ t("admin.orders.amount", { amount: formatToman(refund.amountToman, digits) }) }}</span>
          </div>
          <div v-else-if="refund?.detailsNeeded" class="bg-muted text-muted-foreground flex items-start gap-2 rounded-lg px-3 py-2 text-xs" data-slot="board-refund">
            <CircleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{{ t("admin.orders.board.refundDetailsNeeded") }}
          </div>

          <div v-if="!refund" class="text-muted-foreground flex items-center gap-2 text-xs">
            <span>{{ items }}</span>
            <template v-if="payment"><span aria-hidden="true">·</span><span>{{ payment }}</span></template>
            <span class="text-foreground ms-auto text-sm font-semibold whitespace-nowrap tabular-nums">{{ total }}</span>
          </div>

          <div v-if="blocked" class="bg-status-cancelled/60 text-status-cancelled-foreground flex items-start gap-2 rounded-lg px-3 py-2 text-xs" data-slot="board-locked">
            <Lock class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{{ t("admin.orders.detail.nextStep.requestWaiting") }}
          </div>
          <!-- Only the Needs action step (Start processing) is filled; later steps are quieter. -->
          <Button v-if="movable && next" type="button" size="sm" :variant="state === 'paid' ? 'default' : 'secondary'" class="relative z-10 w-full justify-between" data-slot="board-move" @click="emit('move', card)">
            {{ t(`admin.orders.detail.actions.${ACTION[next]}`) }}
            <ArrowLeft v-if="digits === 'fa'" aria-hidden="true" /><ArrowRight v-else aria-hidden="true" />
          </Button>
          <Button v-else-if="blocked && canReviewRequests" as-child size="sm" variant="outline" class="relative z-10 w-full">
            <NuxtLink :to="`${orderPath}#cancellation-request`">{{ t("admin.orders.detail.nextStep.openRequest") }}</NuxtLink>
          </Button>
          <Button v-else-if="refund && canIssueRefunds" as-child size="sm" class="relative z-10 w-full">
            <NuxtLink :to="orderPath">{{ t("admin.orders.detail.nextStep.refundPending") }}</NuxtLink>
          </Button>
        </div>
      </template>
    </div>
  </article>
</template>
