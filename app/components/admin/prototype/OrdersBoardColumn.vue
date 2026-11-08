<script setup lang="ts">
// PROTOTYPE (throwaway, branch prototype/admin-orders-board): one state column. It is a drop target only for
// a card whose one legal next state is this column; 20 cards at first, then Show more.
// A: plain lane with a coloured dot header (first reference). B: tinted, outlined lane (second reference).
import { dropTargetForElements } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { Button } from "@/components/ui/button";
import type { PrototypeBoardVariant } from "~/composables/admin/usePrototypeBoardVariant";
import type { OrderState } from "~~/shared/constants/database-enums";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { NEXT_STATE, type BoardOrder } from "./orders-board-mock";
import OrdersBoardCard from "./OrdersBoardCard.vue";

const props = defineProps<{
  state: OrderState;
  orders: BoardOrder[];
  variant: PrototypeBoardVariant;
  canFulfill: boolean;
  /** The state of the card being dragged, if any. */
  dragFrom: OrderState | null;
  highlightedId: string | null;
}>();
const emit = defineEmits<{ drop: [id: string]; open: [order: BoardOrder]; move: [order: BoardOrder] }>();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const fa = computed(() => digits.value === "fa");
const camel = (value: string) => value.replace(/[-_]([a-z])/g, (_, letter: string) => letter.toUpperCase());

const PAGE = 20;
const shown = ref(PAGE);
const visible = computed(() => props.orders.slice(0, shown.value));

const legal = computed(() => props.dragFrom !== null && NEXT_STATE[props.dragFrom] === props.state);
const illegal = computed(() => props.dragFrom !== null && props.dragFrom !== props.state && !legal.value);
const over = ref(false);

// Whole class names so the Tailwind scanner sees each one.
const DOT: Record<OrderState, string> = {
  pending_payment: "bg-status-pending-foreground",
  paid: "bg-status-paid-foreground",
  processing: "bg-status-processing-foreground",
  shipped: "bg-status-shipped-foreground",
  delivered: "bg-status-delivered-foreground",
  cancelled: "bg-status-cancelled-foreground",
  expired: "bg-status-expired-foreground",
  refunded: "bg-status-refunded-foreground",
};
const LANE: Record<OrderState, string> = {
  pending_payment: "bg-status-pending/35 border-status-pending-foreground/25",
  paid: "bg-status-paid/35 border-status-paid-foreground/25",
  processing: "bg-status-processing/35 border-status-processing-foreground/25",
  shipped: "bg-status-shipped/35 border-status-shipped-foreground/25",
  delivered: "bg-status-delivered/35 border-status-delivered-foreground/25",
  cancelled: "bg-status-cancelled/35 border-status-cancelled-foreground/25",
  expired: "bg-status-expired/35 border-status-expired-foreground/25",
  refunded: "bg-status-refunded/35 border-status-refunded-foreground/25",
};

const root = ref<HTMLElement | null>(null);
let cleanup: (() => void) | undefined;
onMounted(() => {
  if (!root.value) return;
  cleanup = dropTargetForElements({
    element: root.value,
    canDrop: ({ source }) => source.data.kind === "order-card" && NEXT_STATE[source.data.state as OrderState] === props.state,
    getData: () => ({ state: props.state }),
    onDragEnter: () => (over.value = true),
    onDragLeave: () => (over.value = false),
    onDrop: ({ source }) => {
      over.value = false;
      emit("drop", String(source.data.id));
    },
  });
});
onBeforeUnmount(() => cleanup?.());
</script>

<template>
  <section
    ref="root"
    :aria-label="t(`admin.orders.states.${camel(state)}`)"
    class="flex h-full flex-col rounded-2xl border transition-[opacity,box-shadow,background-color]"
    :class="[
      variant === 'B' ? LANE[state] : 'bg-muted/30 border-transparent',
      legal ? 'ring-primary/70 ring-2 ring-offset-2 ring-offset-background' : '',
      legal && over ? 'bg-primary/10' : '',
      illegal ? 'opacity-40' : '',
    ]"
  >
    <header class="flex items-center gap-2 px-3.5 pt-3.5 pb-3">
      <span v-if="variant === 'A'" class="size-2 shrink-0 rounded-full" :class="DOT[state]" aria-hidden="true" />
      <h2 class="font-semibold" :class="variant === 'B' ? 'text-base' : 'text-sm'">{{ t(`admin.orders.states.${camel(state)}`) }}</h2>
      <span class="text-muted-foreground text-sm tabular-nums">{{ toLocaleDigits(String(orders.length), digits) }}</span>
      <span v-if="legal" class="bg-primary text-primary-foreground ms-auto rounded-full px-2 py-0.5 text-[11px] font-medium">{{ fa ? "اینجا رها کنید" : "Drop here" }}</span>
    </header>
    <div class="flex max-h-[calc(100dvh-18rem)] min-h-48 flex-col gap-2.5 overflow-y-auto px-2.5 pb-2.5">
      <OrdersBoardCard
        v-for="order in visible"
        :key="order.id"
        :order="order"
        :can-fulfill="canFulfill"
        :highlighted="order.id === highlightedId"
        @open="emit('open', order)"
        @move="emit('move', order)"
      />
      <p v-if="orders.length === 0" class="text-muted-foreground px-2 py-8 text-center text-sm">{{ fa ? "سفارشی نیست" : "No orders" }}</p>
      <Button v-if="orders.length > shown" type="button" variant="ghost" size="sm" @click="shown += PAGE">
        {{ fa ? `نمایش بیشتر (${toLocaleDigits(String(orders.length - shown), "fa")})` : `Show more (${orders.length - shown})` }}
      </Button>
    </div>
  </section>
</template>
