<script setup lang="ts">
// The one admin order-state badge (admin-orders spec "Status badges"): a colour from the admin-scoped
// status tokens plus a lucide icon, so the state never depends on colour alone. Used by the list's State
// column and, later, the detail header and its Next step card.
import type { OrderState } from "~~/shared/constants/database-enums";
import { Badge } from "@/components/ui/badge";
import { ORDER_STATE_LOOK } from "./order-state-look";

const props = defineProps<{ state: OrderState }>();
const { t } = useI18n();

const look = computed(() => ORDER_STATE_LOOK[props.state]);
</script>

<template>
  <Badge data-slot="order-state-badge" :data-state="state" :class="look.tone">
    <component :is="look.icon" aria-hidden="true" />
    {{ t(`admin.orders.states.${look.key}`) }}
  </Badge>
</template>
