<script setup lang="ts">
// The order's state as a soft pill with its glyph (Figma `Order status` 127:276, resolved by the Orders
// effort: the 8 real states, "Payment failed" dropped, **Expired** added). The state's name is always
// text; the glyph is decorative. Ended-without-delivery states read in the destructive tone.
import { IconBan, IconBox, IconCircleCheck, IconClock, IconClockOff, IconReceiptRefund, IconTruckDelivery, IconPackageImport } from "@tabler/icons-vue";
import type { Component } from "vue";
import type { OrderState } from "~~/shared/constants/database-enums";
import { orderStateKey } from "~~/shared/utils/profile-orders";

const props = defineProps<{ state: OrderState }>();
const { t } = useI18n();

const ICONS: Record<OrderState, Component> = {
  pending_payment: IconClock,
  paid: IconCircleCheck,
  processing: IconBox,
  shipped: IconTruckDelivery,
  delivered: IconPackageImport,
  expired: IconClockOff,
  cancelled: IconBan,
  refunded: IconReceiptRefund,
};
const danger = computed(() => props.state === "expired" || props.state === "cancelled" || props.state === "refunded");
</script>

<template>
  <span
    data-slot="order-status"
    :data-state="state"
    class="bg-shop-soft inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium"
    :class="danger ? 'text-shop-destructive' : 'text-shop-ink'"
  >
    <component :is="ICONS[state]" aria-hidden="true" :size="14" />
    {{ t(`profile.orders.states.${orderStateKey(state)}`) }}
  </span>
</template>
