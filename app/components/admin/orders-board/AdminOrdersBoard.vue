<script setup lang="ts">
// The Orders Board (admin-orders spec "Board view"): the 8 state columns in the shadcn Carousel, cards moved one
// step forward by dragging their top bar or with their button, through the same fulfillment actions as the order
// page (Processing at once, Shipped with the tracking-code dialog, Delivered after a confirm). A move shows at once
// and is undone if the server refuses it. While a card is held near the board's edge or over Previous/Next, the
// carousel slides one column at a time.
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import { dropTargetForElements, monitorForElements } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { announce } from "@atlaskit/pragmatic-drag-and-drop-live-region";
import { ChevronLeftIcon, ChevronRightIcon } from "@lucide/vue";
import { useIntervalFn } from "@vueuse/core";
import { useQueryClient } from "@tanstack/vue-query";
import { toast } from "vue-sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from "@/components/ui/carousel";
import type { UnwrapRefCarouselApi } from "@/components/ui/carousel/interface";
import { DataTableEmpty } from "@/components/ui/data-table";
import AdminOrderTrackingDialog from "~/components/admin/AdminOrderTrackingDialog.vue";
import { useAdminCan } from "~/composables/admin/useAdminCan";
import { ADMIN_ORDERS_KEY, useOptimisticBoardMove, useOrderMutations, type BoardFilters } from "~/composables/admin/useAdminOrders";
import type { OrderState } from "~~/shared/constants/database-enums";
import type { AdminOrderBoardCard } from "~~/shared/schemas/admin-orders-board";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { BOARD_NEXT_STATE, BOARD_STATES, edgeSlide } from "~~/shared/utils/order-board";
import AdminOrdersBoardColumn from "./AdminOrdersBoardColumn.vue";
import { BOARD_CARD_KIND, keepHandleDrag, swipeUnlessHandle } from "./board-drag";

const props = defineProps<{ filters: BoardFilters; hasFilters: boolean }>();
const emit = defineEmits<{ clearFilters: [] }>();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const dir = computed<"rtl" | "ltr">(() => (digits.value === "fa" ? "rtl" : "ltr"));
const camel = (value: string) => value.replace(/[-_]([a-z])/g, (_, letter: string) => letter.toUpperCase());
const stateLabel = (state: OrderState) => t(`admin.orders.states.${camel(state)}`);
const numberOf = (card: { orderNumber: number }) => toLocaleDigits(String(card.orderNumber), digits.value);

const can = useAdminCan();
const canFulfill = computed(() => can("manage-order-fulfillment"));
const canReviewRequests = computed(() => can("review-cancellation-requests"));
const canIssueRefunds = computed(() => can("issue-refunds"));
// The clock for "Paid 3 h ago", Waiting long and the payment window, ticking every 30 s.
const now = ref(new Date());
useIntervalFn(() => (now.value = new Date()), 30_000);

// --- empty states: every column loaded and empty ------------------------------------------------------------------
const totals = ref<Partial<Record<OrderState, number | undefined>>>({});
const allEmpty = computed(() => BOARD_STATES.every((state) => totals.value[state] === 0));
const setTotal = (state: OrderState, total: number | undefined) => (totals.value = { ...totals.value, [state]: total });

// --- moves ----------------------------------------------------------------------------------------------------------
const queryClient = useQueryClient();
const optimisticMove = useOptimisticBoardMove();
const { transition } = useOrderMutations();
const pending = computed(() => transition.isPending.value);
// The card a dialog is about stays set while the dialog closes (the confirm button closes it before its click runs).
const shipTarget = ref<AdminOrderBoardCard | null>(null);
const deliverTarget = ref<AdminOrderBoardCard | null>(null);
const shipOpen = ref(false);
const deliverOpen = ref(false);
const highlightedId = ref<string | null>(null);

const refetchBoard = () => queryClient.invalidateQueries({ queryKey: [...ADMIN_ORDERS_KEY, "board"] });

/** Shared failure handling, as on the order page; returns true when the error was handled. */
function handleError(error: unknown): boolean {
  const parsed = parseApiError(error);
  if (parsed.code === "invalid_transition" || parsed.status === 404) {
    shipOpen.value = deliverOpen.value = false;
    toast.error(t("admin.orders.detail.toast.stale"));
    void refetchBoard();
    return true;
  }
  if (parsed.code === "cancellation_pending") {
    shipOpen.value = false;
    toast.error(t("admin.orders.detail.toast.requestPending"));
    void refetchBoard();
    return true;
  }
  if (parsed.status === 403) {
    void refetchBoard();
    return true;
  }
  return parsed.status === 401;
}

async function run(card: AdminOrderBoardCard, to: "processing" | "shipped" | "delivered", trackingCode?: string | null) {
  const undo = optimisticMove(card.id, card.state, to, props.filters);
  try {
    await transition.mutateAsync({ id: card.id, body: { to, expectedState: card.state, ...(to === "shipped" ? { trackingCode: trackingCode ?? null } : {}) } });
    shipOpen.value = deliverOpen.value = false;
    toast.success(t(`admin.orders.detail.toast.${to}`));
    announce(t("admin.orders.board.moved", { number: numberOf(card), state: stateLabel(to) }));
    highlightedId.value = card.id;
    setTimeout(() => highlightedId.value === card.id && (highlightedId.value = null), 2000);
    showColumn(to);
  } catch (error) {
    undo();
    announce(t("admin.orders.board.returned", { number: numberOf(card), state: stateLabel(card.state) }));
    if (!handleError(error)) toast.error(t("admin.orders.detail.toast.failed"));
  }
}

/** A drop or a button press: Processing at once, Shipped and Delivered after their dialogs. */
function requestMove(card: AdminOrderBoardCard) {
  const to = BOARD_NEXT_STATE[card.state];
  if (!to || pending.value) return;
  if (to === "processing") void run(card, to);
  else if (to === "shipped") {
    shipTarget.value = card;
    shipOpen.value = true;
  } else {
    deliverTarget.value = card;
    deliverOpen.value = true;
  }
}

/** A drop names the card by id; find it in the source column's cache. */
function onDrop(id: string, from: OrderState) {
  const card = queryClient
    .getQueriesData<{ pages: { items: AdminOrderBoardCard[] }[] }>({ queryKey: [...ADMIN_ORDERS_KEY, "board", from] })
    .flatMap(([, data]) => data?.pages.flatMap((page) => page.items) ?? [])
    .find((item) => item.id === id);
  if (card) requestMove(card);
}

// --- carousel and drag ----------------------------------------------------------------------------------------------
const api = ref<UnwrapRefCarouselApi>();
const viewport = ref<HTMLElement | null>(null);
const prevZone = ref<HTMLElement | null>(null);
const nextZone = ref<HTMLElement | null>(null);
const dragFrom = ref<OrderState | null>(null);
const carouselOpts = computed(() => ({ align: "start" as const, containScroll: "trimSnaps" as const, direction: dir.value, watchDrag: swipeUnlessHandle }));

function showColumn(state: OrderState) {
  const index = BOARD_STATES.indexOf(state);
  if (api.value && !api.value.slidesInView().includes(index)) api.value.scrollTo(index);
}

const SLIDE_EVERY_MS = 550;
let lastSlide = 0;
let zoneTimer: ReturnType<typeof setInterval> | undefined;
const slide = (direction: "prev" | "next") => (direction === "prev" ? api.value?.scrollPrev() : api.value?.scrollNext());
const stopZone = () => {
  clearInterval(zoneTimer);
  zoneTimer = undefined;
};
const startZone = (direction: "prev" | "next") => {
  stopZone();
  slide(direction);
  zoneTimer = setInterval(() => slide(direction), SLIDE_EVERY_MS);
};

let cleanup: (() => void) | undefined;
onMounted(() => {
  viewport.value?.addEventListener("dragstart", keepHandleDrag, true);
  const isCard = ({ source }: { source: { data: Record<string | symbol, unknown> } }) => source.data.kind === BOARD_CARD_KIND;
  const parts = [
    () => viewport.value?.removeEventListener("dragstart", keepHandleDrag, true),
    monitorForElements({
      canMonitor: isCard,
      onDragStart: ({ source }) => (dragFrom.value = source.data.state as OrderState),
      onDrag: ({ location }) => {
        const rect = viewport.value?.getBoundingClientRect();
        if (!rect || Date.now() - lastSlide < SLIDE_EVERY_MS) return;
        const direction = edgeSlide(location.current.input.clientX, rect, dir.value, Math.min(96, rect.width / 6));
        if (!direction) return;
        lastSlide = Date.now();
        slide(direction);
      },
      onDrop: () => {
        dragFrom.value = null;
        stopZone();
      },
    }),
  ];
  for (const [element, direction] of [
    [prevZone.value, "prev"],
    [nextZone.value, "next"],
  ] as const) {
    if (element) parts.push(dropTargetForElements({ element, canDrop: isCard, onDragEnter: () => startZone(direction), onDragLeave: stopZone, onDrop: stopZone }));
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
    <template v-if="allEmpty">
      <DataTableEmpty v-if="hasFilters" :title="t('admin.orders.noResults.title')" :description="t('admin.orders.noResults.description')">
        <Button type="button" variant="outline" @click="emit('clearFilters')">{{ t("admin.orders.clearFilters") }}</Button>
      </DataTableEmpty>
      <DataTableEmpty v-else :title="t('admin.orders.empty.all')" description="" />
    </template>

    <Carousel v-show="!allEmpty" :opts="carouselOpts" class="flex flex-col gap-3" :aria-label="t('admin.orders.board.label')" @init-api="(value) => (api = value)">
      <div class="flex items-center gap-2">
        <p class="text-muted-foreground text-sm">{{ canFulfill ? t("admin.orders.board.hint") : t("admin.orders.detail.viewOnlyNote") }}</p>
        <div class="ms-auto flex shrink-0 gap-1">
          <span ref="prevZone" class="inline-flex rounded-full p-1 transition-colors" :class="dragFrom ? 'bg-primary/10 ring-primary/40 ring-1' : ''">
            <CarouselPrevious class="static translate-y-0">
              <ChevronLeftIcon class="rtl:rotate-180" aria-hidden="true" />
              <span class="sr-only">{{ t("admin.orders.board.previous") }}</span>
            </CarouselPrevious>
          </span>
          <span ref="nextZone" class="inline-flex rounded-full p-1 transition-colors" :class="dragFrom ? 'bg-primary/10 ring-primary/40 ring-1' : ''">
            <CarouselNext class="static translate-y-0">
              <ChevronRightIcon class="rtl:rotate-180" aria-hidden="true" />
              <span class="sr-only">{{ t("admin.orders.board.next") }}</span>
            </CarouselNext>
          </span>
        </div>
      </div>
      <div ref="viewport">
        <CarouselContent class="-ms-3 py-1">
          <CarouselItem v-for="state in BOARD_STATES" :key="state" class="basis-[85%] ps-3 sm:basis-[320px]">
            <AdminOrdersBoardColumn
              :state="state"
              :filters="filters"
              :can-fulfill="canFulfill"
              :can-review-requests="canReviewRequests"
              :can-issue-refunds="canIssueRefunds"
              :drag-from="dragFrom"
              :highlighted-id="highlightedId"
              :now="now"
              @drop="onDrop"
              @move="requestMove"
              @total="setTotal"
            />
          </CarouselItem>
        </CarouselContent>
      </div>
    </Carousel>

    <AdminOrderTrackingDialog
      v-model:open="shipOpen"
      mode="ship"
      :order-number="shipTarget ? numberOf(shipTarget) : ''"
      :initial-code="null"
      :pending="pending"
      @confirm="(code) => shipTarget && run(shipTarget, 'shipped', code)"
    />
    <AlertDialog v-model:open="deliverOpen">
      <AlertDialogContent data-slot="order-deliver-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t("admin.orders.detail.dialogs.deliver.title", { number: deliverTarget ? numberOf(deliverTarget) : "" }) }}</AlertDialogTitle>
          <AlertDialogDescription>{{ t("admin.orders.detail.dialogs.deliver.description") }}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="pending">{{ t("admin.orders.detail.dialogs.cancel") }}</AlertDialogCancel>
          <AlertDialogAction :disabled="pending" @click.prevent="deliverTarget && run(deliverTarget, 'delivered')">{{ t("admin.orders.detail.dialogs.deliver.confirm") }}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
