<script setup lang="ts">
// One Orders Board column (admin-orders spec "Board view"): its own query (20 cards, Show more for the next 20),
// a header with the state's icon in its colour, and a drop target that accepts only a card whose one legal next
// state is this column.
import { dropTargetForElements } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ORDER_STATE_LOOK } from "~/components/admin/order-state-look";
import { useAdminOrderBoardColumn, type BoardFilters } from "~/composables/admin/useAdminOrders";
import type { OrderState } from "~~/shared/constants/database-enums";
import type { AdminOrderBoardCard } from "~~/shared/schemas/admin-orders-board";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { canDropOn } from "~~/shared/utils/order-board";
import AdminOrdersBoardCard from "./AdminOrdersBoardCard.vue";
import { BOARD_CARD_KIND } from "./board-drag";

const props = defineProps<{
  state: OrderState;
  filters: BoardFilters;
  canFulfill: boolean;
  canReviewRequests: boolean;
  canIssueRefunds: boolean;
  /** The state of the card being dragged, if any. */
  dragFrom: OrderState | null;
  highlightedId: string | null;
  now: Date;
}>();
const emit = defineEmits<{ drop: [id: string, from: OrderState]; move: [card: AdminOrderBoardCard]; total: [state: OrderState, total: number | undefined] }>();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));

const look = computed(() => ORDER_STATE_LOOK[props.state]);
const name = computed(() => t(`admin.orders.states.${look.value.key}`));

const query = useAdminOrderBoardColumn(props.state, toRef(props, "filters"));
const cards = computed(() => query.data.value?.pages.flatMap((page) => page.items) ?? []);
const total = computed(() => query.data.value?.pages[0]?.total);
const remaining = computed(() => (total.value ?? 0) - cards.value.length);
watch(total, (value) => emit("total", props.state, value), { immediate: true });

const legal = computed(() => props.dragFrom !== null && canDropOn(props.dragFrom, props.state));
const refused = computed(() => props.dragFrom !== null && props.dragFrom !== props.state && !legal.value);
const over = ref(false);

const root = ref<HTMLElement | null>(null);
let cleanup: (() => void) | undefined;
onMounted(() => {
  if (!root.value) return;
  cleanup = dropTargetForElements({
    element: root.value,
    canDrop: ({ source }) => source.data.kind === BOARD_CARD_KIND && canDropOn(source.data.state as OrderState, props.state),
    onDragEnter: () => (over.value = true),
    onDragLeave: () => (over.value = false),
    onDrop: ({ source }) => {
      over.value = false;
      emit("drop", String(source.data.id), source.data.state as OrderState);
    },
  });
});
onBeforeUnmount(() => cleanup?.());
</script>

<template>
  <section
    ref="root"
    :aria-labelledby="`board-column-${state}`"
    :data-slot="'board-column'"
    :data-state="state"
    :data-drop="legal ? 'legal' : refused ? 'refused' : undefined"
    class="bg-muted/30 flex h-full flex-col rounded-2xl border border-transparent transition-[opacity,box-shadow,background-color]"
    :class="[legal ? 'ring-primary/70 ring-offset-background ring-2 ring-offset-2' : '', legal && over ? 'bg-primary/10' : '', refused ? 'opacity-40' : '']"
  >
    <header class="flex items-center gap-2 px-3.5 pt-3.5 pb-3">
      <component :is="look.icon" class="size-4 shrink-0" :class="look.text" aria-hidden="true" />
      <h2 :id="`board-column-${state}`" class="text-sm font-semibold">{{ name }}</h2>
      <span v-if="total !== undefined" class="text-muted-foreground text-sm tabular-nums" data-slot="board-column-count">{{ toLocaleDigits(String(total), digits) }}</span>
      <span v-if="legal" class="bg-primary text-primary-foreground ms-auto rounded-full px-2 py-0.5 text-[11px] font-medium">{{ t("admin.orders.board.dropHere") }}</span>
    </header>

    <div class="flex max-h-[calc(100dvh-16rem)] min-h-48 flex-col gap-2.5 overflow-y-auto px-2.5 pb-2.5" :class="query.isPlaceholderData.value ? 'opacity-60' : undefined">
      <div v-if="query.isError.value && !query.data.value" role="alert" class="flex flex-col items-start gap-2 rounded-xl border p-3">
        <p class="text-sm">{{ t("admin.orders.board.loadError") }}</p>
        <Button type="button" variant="outline" size="sm" @click="query.refetch()">{{ t("admin.shell.retry") }}</Button>
      </div>
      <template v-else-if="query.isPending.value">
        <Skeleton v-for="index in 3" :key="index" class="h-28 w-full rounded-xl" />
      </template>
      <template v-else>
        <ul class="flex flex-col gap-2.5" :aria-labelledby="`board-column-${state}`">
          <li v-for="card in cards" :key="card.id">
            <AdminOrdersBoardCard
              :card="card"
              :can-fulfill="canFulfill"
              :can-review-requests="canReviewRequests"
              :can-issue-refunds="canIssueRefunds"
              :highlighted="card.id === highlightedId"
              :now="now"
              @move="emit('move', $event)"
            />
          </li>
        </ul>
        <p v-if="cards.length === 0" class="text-muted-foreground px-2 py-8 text-center text-sm">{{ t("admin.orders.board.empty") }}</p>
        <Button v-if="query.hasNextPage.value" type="button" variant="ghost" size="sm" :loading="query.isFetchingNextPage.value" data-slot="board-show-more" @click="query.fetchNextPage()">
          {{ query.isFetchNextPageError.value ? t("admin.shell.retry") : t("admin.orders.board.showMore", { count: toLocaleDigits(String(remaining), digits) }) }}
        </Button>
      </template>
    </div>
  </section>
</template>
