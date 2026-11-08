<script setup lang="ts">
// PROTOTYPE (throwaway, branch prototype/admin-orders-board): the Orders Board view on mock data.
// Question: what should the kanban look like, and does a shadcn (Embla) carousel keep sliding while a
// card is dragged? Columns are the 8 states in order; only the one legal next column accepts a drop.
// Processing applies at once, Shipped asks for the optional tracking code, Delivered asks to confirm.
import type { UnwrapRefCarouselApi } from "@/components/ui/carousel/interface";
type EmblaCarouselType = NonNullable<UnwrapRefCarouselApi>;
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import { dropTargetForElements, monitorForElements } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { announce } from "@atlaskit/pragmatic-drag-and-drop-live-region";
import { toast } from "vue-sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from "@/components/ui/carousel";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PrototypeBoardVariant } from "~/composables/admin/usePrototypeBoardVariant";
import type { OrderState } from "~~/shared/constants/database-enums";
import type { OrderFilterFlag } from "~~/shared/schemas/admin-orders";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { BOARD_STATES, makeMockOrders, NEXT_STATE, OLDEST_FIRST, type BoardOrder } from "./orders-board-mock";
import OrdersBoardColumn from "./OrdersBoardColumn.vue";

const props = defineProps<{ variant: PrototypeBoardVariant; canFulfill: boolean; q?: string; flag?: OrderFilterFlag }>();
const { t, locale } = useI18n();
const fa = computed(() => locale.value !== "en");
const camel = (value: string) => value.replace(/[-_]([a-z])/g, (_, letter: string) => letter.toUpperCase());
const stateLabel = (state: OrderState) => t(`admin.orders.states.${camel(state)}`);
const num = (order: BoardOrder) => toLocaleDigits(String(order.orderNumber), fa.value ? "fa" : "en");

const orders = ref<BoardOrder[]>(makeMockOrders());
const filtered = computed(() => {
  const q = props.q?.trim().toLowerCase();
  return orders.value.filter((order) => {
    if (props.flag && !(props.flag === "refund-pending" ? order.flags.some((f) => f.startsWith("refund")) : order.flags.includes(props.flag))) return false;
    if (!q) return true;
    return String(order.orderNumber).includes(q) || order.purchaserName.toLowerCase().includes(q);
  });
});
const byState = computed(() => {
  const map = Object.fromEntries(BOARD_STATES.map((s) => [s, [] as BoardOrder[]])) as Record<OrderState, BoardOrder[]>;
  for (const order of filtered.value) map[order.state].push(order);
  for (const state of BOARD_STATES) {
    const asc = OLDEST_FIRST.includes(state);
    map[state].sort((a, b) => (asc ? 1 : -1) * a.createdAt.localeCompare(b.createdAt));
  }
  return map;
});

// --- moving ------------------------------------------------------------------------------------
const highlightedId = ref<string | null>(null);
const shipTarget = ref<BoardOrder | null>(null);
const deliverTarget = ref<BoardOrder | null>(null);
const trackingCode = ref("");
const trackingError = computed(() => (trackingCode.value.trim() && !/^[A-Za-z0-9-]{1,50}$/.test(trackingCode.value.trim()) ? (fa.value ? "فقط حروف، رقم یا خط تیره (حداکثر ۵۰)" : "Letters, digits or hyphens only (up to 50)") : ""));

function apply(order: BoardOrder, to: OrderState) {
  order.state = to;
  order.stateSince = new Date().toISOString();
  if (to === "shipped") order.trackingCode = trackingCode.value.trim() || null;
  highlightedId.value = order.id;
  setTimeout(() => highlightedId.value === order.id && (highlightedId.value = null), 2000);
  const text = fa.value ? `سفارش ${num(order)} به ${stateLabel(to)} رفت` : `Order ${num(order)} moved to ${stateLabel(to)}`;
  toast.success(text);
  announce(text);
  scrollToState(to);
}
function requestMove(order: BoardOrder) {
  const to = NEXT_STATE[order.state];
  if (!to) return;
  if (to === "processing") apply(order, to);
  else if (to === "shipped") {
    trackingCode.value = "";
    shipTarget.value = order;
  } else deliverTarget.value = order;
}
function confirmShip() {
  if (!shipTarget.value || trackingError.value) return;
  apply(shipTarget.value, "shipped");
  shipTarget.value = null;
}
function confirmDeliver() {
  if (deliverTarget.value) apply(deliverTarget.value, "delivered");
  deliverTarget.value = null;
}
function onDrop(id: string) {
  const order = orders.value.find((o) => o.id === id);
  if (order) requestMove(order);
}
function open(order: BoardOrder) {
  toast(fa.value ? `باز کردن سفارش ${num(order)}` : `Would open order ${num(order)}`, { description: `/admin/orders/${order.id}` });
}

// --- carousel + drag ---------------------------------------------------------------------------
const api = ref<EmblaCarouselType>();
const viewport = ref<HTMLElement | null>(null);
const prevZone = ref<HTMLElement | null>(null);
const nextZone = ref<HTMLElement | null>(null);
const dragFrom = ref<OrderState | null>(null);

const carouselOpts = computed(() => ({
  align: "start" as const,
  containScroll: "trimSnaps" as const,
  direction: fa.value ? ("rtl" as const) : ("ltr" as const),
  // A mouse drag that starts on a card is a card drag, not a carousel swipe; touch keeps swiping (a long
  // press starts the card drag and cancels Embla's pointer).
  watchDrag: (_api: EmblaCarouselType, event: MouseEvent | TouchEvent) =>
    event.type.startsWith("touch") || !(event.target as Element | null)?.closest("[data-board-card]"),
}));
function scrollToState(state: OrderState) {
  const index = BOARD_STATES.indexOf(state);
  if (api.value && !api.value.slidesInView().includes(index)) api.value.scrollTo(index);
}

let lastEdgeScroll = 0;
let zoneTimer: ReturnType<typeof setInterval> | undefined;
const stopZone = () => {
  clearInterval(zoneTimer);
  zoneTimer = undefined;
};
const startZone = (direction: "prev" | "next") => {
  stopZone();
  const go = () => (direction === "prev" ? api.value?.scrollPrev() : api.value?.scrollNext());
  go();
  zoneTimer = setInterval(go, 550);
};
let cleanup: (() => void) | undefined;
// Embla cancels every `dragstart` inside its root (to stop image ghost drags), which would kill the card's
// native drag before pragmatic (bound on `document`) sees it. This ancestor capture listener runs first and
// makes preventDefault a no-op for card drags only.
function keepCardDrag(event: DragEvent) {
  if ((event.target as Element | null)?.closest?.("[data-board-card]")) event.preventDefault = () => {};
}
onMounted(() => {
  viewport.value?.addEventListener("dragstart", keepCardDrag, true);
  const parts = [
    () => viewport.value?.removeEventListener("dragstart", keepCardDrag, true),
    monitorForElements({
      canMonitor: ({ source }) => source.data.kind === "order-card",
      onDragStart: ({ source }) => (dragFrom.value = source.data.state as OrderState),
      onDrag: ({ location }) => {
        // Holding a card near the board's start or end edge slides the carousel one column at a time.
        const rect = viewport.value?.getBoundingClientRect();
        if (!rect || !api.value) return;
        const x = location.current.input.clientX;
        const zone = Math.min(96, rect.width / 6);
        const now = Date.now();
        if (now - lastEdgeScroll < 550) return;
        const nearRight = x > rect.right - zone && x <= rect.right + 8;
        const nearLeft = x < rect.left + zone && x >= rect.left - 8;
        if (!nearRight && !nearLeft) return;
        lastEdgeScroll = now;
        const forward = fa.value ? nearLeft : nearRight;
        if (forward) api.value.scrollNext();
        else api.value.scrollPrev();
      },
      onDrop: () => {
        dragFrom.value = null;
        stopZone();
      },
    }),
  ];
  // Hovering the Previous/Next arrows with a card also slides.
  for (const [element, direction] of [[prevZone.value, "prev"], [nextZone.value, "next"]] as const) {
    if (!element) continue;
    parts.push(
      dropTargetForElements({
        element,
        canDrop: ({ source }) => source.data.kind === "order-card",
        onDragEnter: () => startZone(direction),
        onDragLeave: stopZone,
        onDrop: stopZone,
      }),
    );
  }
  cleanup = combine(...parts);
});
onBeforeUnmount(() => {
  cleanup?.();
  stopZone();
});
</script>

<template>
  <div class="flex flex-col gap-3" data-slot="orders-board">
    <Carousel :opts="carouselOpts" class="flex flex-col gap-3" :aria-label="fa ? 'تابلوی سفارش‌ها' : 'Orders board'" @init-api="(value) => (api = value)">
      <div class="flex items-center gap-2">
        <p class="text-muted-foreground text-sm">
          {{ canFulfill ? (fa ? "کارت را به ستون بعدی بکشید یا از منوی «انتقال» استفاده کنید." : "Drag a card to the next column, or use its Move menu.") : (fa ? "فقط مشاهده" : "View only") }}
        </p>
        <div class="ms-auto flex gap-1">
          <span ref="prevZone" class="inline-flex rounded-full p-1" :class="dragFrom ? 'bg-primary/10 ring-primary/40 ring-1' : ''">
            <CarouselPrevious class="static translate-y-0" />
          </span>
          <span ref="nextZone" class="inline-flex rounded-full p-1" :class="dragFrom ? 'bg-primary/10 ring-primary/40 ring-1' : ''">
            <CarouselNext class="static translate-y-0" />
          </span>
        </div>
      </div>
      <div ref="viewport">
        <CarouselContent class="-ms-3 py-1">
          <CarouselItem v-for="state in BOARD_STATES" :key="state" class="basis-[85%] ps-3 sm:basis-[320px]">
            <OrdersBoardColumn
              :state="state"
              :orders="byState[state]"
              :variant="variant"
              :can-fulfill="canFulfill"
              :drag-from="dragFrom"
              :highlighted-id="highlightedId"
              @drop="onDrop"
              @open="open"
              @move="requestMove"
            />
          </CarouselItem>
        </CarouselContent>
      </div>
    </Carousel>

    <Dialog :open="shipTarget !== null" @update:open="(value) => !value && (shipTarget = null)">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{{ t("admin.orders.detail.actions.markShipped") }} · {{ shipTarget ? num(shipTarget) : "" }}</DialogTitle>
          <DialogDescription>{{ fa ? "کد رهگیری اختیاری است. پیامک ارسال به مشتری فرستاده می‌شود." : "The tracking code is optional. The shopper gets the shipped text." }}</DialogDescription>
        </DialogHeader>
        <form class="grid gap-2" @submit.prevent="confirmShip">
          <Label for="proto-tracking">{{ fa ? "کد رهگیری" : "Tracking code" }}</Label>
          <Input id="proto-tracking" v-model="trackingCode" dir="ltr" :aria-invalid="Boolean(trackingError)" />
          <p v-if="trackingError" class="text-destructive text-sm">{{ trackingError }}</p>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" @click="shipTarget = null">{{ fa ? "انصراف" : "Cancel" }}</Button>
          <Button type="button" :disabled="Boolean(trackingError)" @click="confirmShip">{{ t("admin.orders.detail.actions.markShipped") }}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <AlertDialog :open="deliverTarget !== null" @update:open="(value) => !value && (deliverTarget = null)">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{ fa ? `سفارش ${deliverTarget ? num(deliverTarget) : ""} تحویل شد؟` : `Mark order ${deliverTarget ? num(deliverTarget) : ""} delivered?` }}</AlertDialogTitle>
          <AlertDialogDescription>{{ fa ? "پیامک تحویل برای مشتری فرستاده می‌شود." : "The shopper gets the delivered text." }}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{{ fa ? "انصراف" : "Cancel" }}</AlertDialogCancel>
          <AlertDialogAction @click="confirmDeliver">{{ t("admin.orders.detail.actions.markDelivered") }}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
