<script setup lang="ts">
// PROTOTYPE (throwaway, branch prototype/admin-orders-board): one state column. It is a drop target only for
// a card whose one legal next state is this column; 20 cards at first, then Show more.
import { dropTargetForElements } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { Button } from "@/components/ui/button";
import AdminOrderStateBadge from "~/components/admin/AdminOrderStateBadge.vue";
import type { PrototypeBoardVariant } from "~/composables/admin/usePrototypeBoardVariant";
import type { OrderState } from "~~/shared/constants/database-enums";
import type { AdminOrderListItem } from "~~/shared/schemas/admin-orders";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { NEXT_STATE } from "./orders-board-mock";
import OrdersBoardCard from "./OrdersBoardCard.vue";

const props = defineProps<{
  state: OrderState;
  orders: AdminOrderListItem[];
  variant: PrototypeBoardVariant;
  canFulfill: boolean;
  /** The state of the card being dragged, if any. */
  dragFrom: OrderState | null;
  highlightedId: string | null;
}>();
const emit = defineEmits<{ drop: [id: string]; open: [order: AdminOrderListItem]; move: [order: AdminOrderListItem] }>();
const { locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const fa = computed(() => digits.value === "fa");

const PAGE = 20;
const shown = ref(PAGE);
const visible = computed(() => props.orders.slice(0, shown.value));

const legal = computed(() => props.dragFrom !== null && NEXT_STATE[props.dragFrom] === props.state);
const illegal = computed(() => props.dragFrom !== null && props.dragFrom !== props.state && !legal.value);
const over = ref(false);

const TINT: Record<OrderState, string> = {
  pending_payment: "bg-status-pending/50",
  paid: "bg-status-paid/50",
  processing: "bg-status-processing/50",
  shipped: "bg-status-shipped/50",
  delivered: "bg-status-delivered/50",
  cancelled: "bg-status-cancelled/50",
  expired: "bg-status-expired/50",
  refunded: "bg-status-refunded/50",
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
    :aria-label="state"
    class="flex h-full flex-col rounded-xl border transition-[opacity,box-shadow]"
    :class="[
      variant === 'C' ? [TINT[state], 'border-transparent'] : 'bg-muted/40',
      legal ? 'ring-primary ring-2 ring-offset-2 ring-offset-background' : '',
      legal && over ? 'bg-primary/10' : '',
      illegal ? 'opacity-45' : '',
    ]"
  >
    <header class="flex items-center gap-2 px-3 pt-3 pb-2">
      <AdminOrderStateBadge :state="state" />
      <span class="text-muted-foreground text-sm tabular-nums">{{ toLocaleDigits(String(orders.length), digits) }}</span>
      <span v-if="illegal" class="text-muted-foreground ms-auto text-xs">{{ fa ? "اینجا نمی‌شود" : "Can't move here" }}</span>
      <span v-else-if="legal" class="text-primary ms-auto text-xs font-medium">{{ fa ? "اینجا رها کنید" : "Drop here" }}</span>
    </header>
    <div class="flex max-h-[calc(100dvh-20rem)] min-h-48 flex-col gap-2 overflow-y-auto px-2 pb-2">
      <OrdersBoardCard
        v-for="order in visible"
        :key="order.id"
        :order="order"
        :variant="variant"
        :can-fulfill="canFulfill"
        :highlighted="order.id === highlightedId"
        @open="emit('open', order)"
        @move="emit('move', order)"
      />
      <p v-if="orders.length === 0" class="text-muted-foreground px-2 py-6 text-center text-sm">{{ fa ? "سفارشی نیست" : "No orders" }}</p>
      <Button v-if="orders.length > shown" type="button" variant="ghost" size="sm" @click="shown += PAGE">
        {{ fa ? `نمایش بیشتر (${toLocaleDigits(String(orders.length - shown), "fa")})` : `Show more (${orders.length - shown})` }}
      </Button>
    </div>
  </section>
</template>
