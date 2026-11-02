<script setup lang="ts">
// The one admin order-state badge (admin-orders spec "Status badges"): a colour from the admin-scoped
// status tokens plus a lucide icon, so the state never depends on colour alone. Used by the list's State
// column and, later, the detail header and its Next step card.
import { CircleCheck, CircleX, Clock, Hourglass, Package, PackageCheck, Truck, Undo2 } from "@lucide/vue";
import type { Component } from "vue";
import type { OrderState } from "~~/shared/constants/database-enums";
import { Badge } from "@/components/ui/badge";

const props = defineProps<{ state: OrderState }>();
const { t } = useI18n();

// Whole class names, so the Tailwind scanner sees every one.
const LOOK: Record<OrderState, { icon: Component; tone: string; key: string }> = {
  pending_payment: { icon: Clock, tone: "bg-status-pending text-status-pending-foreground", key: "pendingPayment" },
  paid: { icon: CircleCheck, tone: "bg-status-paid text-status-paid-foreground", key: "paid" },
  processing: { icon: Package, tone: "bg-status-processing text-status-processing-foreground", key: "processing" },
  shipped: { icon: Truck, tone: "bg-status-shipped text-status-shipped-foreground", key: "shipped" },
  delivered: { icon: PackageCheck, tone: "bg-status-delivered text-status-delivered-foreground", key: "delivered" },
  cancelled: { icon: CircleX, tone: "bg-status-cancelled text-status-cancelled-foreground", key: "cancelled" },
  expired: { icon: Hourglass, tone: "bg-status-expired text-status-expired-foreground", key: "expired" },
  refunded: { icon: Undo2, tone: "bg-status-refunded text-status-refunded-foreground", key: "refunded" },
};
const look = computed(() => LOOK[props.state]);
</script>

<template>
  <Badge data-slot="order-state-badge" :data-state="state" :class="look.tone">
    <component :is="look.icon" aria-hidden="true" />
    {{ t(`admin.orders.states.${look.key}`) }}
  </Badge>
</template>
