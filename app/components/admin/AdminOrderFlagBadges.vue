<script setup lang="ts">
import { Badge } from "@/components/ui/badge";
import type { OrderRowFlag } from "~~/shared/schemas/admin-orders";

// The flags of an order (admin-orders spec "Terms"), coloured with the admin status roles: shared by the
// Orders list's Flags column and the order page's header.
defineProps<{ flags: OrderRowFlag[] }>();
const { t } = useI18n();
const camel = (value: string) => value.replace(/[-_]([a-z])/g, (_, letter: string) => letter.toUpperCase());

// Whole class names so the Tailwind scanner sees each one.
const TONE: Record<OrderRowFlag, string> = {
  "cancellation-requested": "bg-status-cancelled text-status-cancelled-foreground",
  "payment-under-review": "bg-status-pending text-status-pending-foreground",
  "refund-pending": "bg-status-refunded text-status-refunded-foreground",
  "refund-details-needed": "bg-status-refunded text-status-refunded-foreground",
  "delivery-corrected": "bg-status-shipped text-status-shipped-foreground",
  "gift-wrap": "bg-status-processing text-status-processing-foreground",
};
</script>

<template>
  <div class="flex flex-wrap gap-1" data-slot="order-flags">
    <Badge v-for="flag in flags" :key="flag" :data-flag="flag" :class="TONE[flag]">{{ t(`admin.orders.flags.${camel(flag)}`) }}</Badge>
  </div>
</template>
