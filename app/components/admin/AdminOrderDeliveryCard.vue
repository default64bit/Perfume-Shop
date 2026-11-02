<script setup lang="ts">
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import type { AdminOrderDestination, AdminOrderDetail } from "~~/shared/schemas/admin-order-detail";
import { provinceName } from "~~/shared/utils/provinces";

// Delivery (admin-orders spec "Order detail layout"): the recipient and the active destination, then the
// history: the checkout snapshot followed by each correction with the admin, the internal reason and the date.
const props = defineProps<{ delivery: AdminOrderDetail["delivery"] }>();
const { t, phone, dateTime, digits } = useAdminOrderFormat();
const province = (key: string) => provinceName(key, digits.value);
const nameOf = (destination: AdminOrderDestination) => [destination.recipientGivenName, destination.recipientFamilyName].filter(Boolean).join(" ") || t("admin.orders.detail.delivery.noRecipientName");
const corrected = computed(() => props.delivery.corrections.length > 0);
</script>

<template>
  <Card data-slot="delivery-card">
    <CardHeader>
      <CardTitle class="flex flex-wrap items-center gap-2">
        <h2>{{ t("admin.orders.detail.delivery.title") }}</h2>
        <Badge v-if="corrected" class="bg-status-shipped text-status-shipped-foreground" data-slot="corrected-badge">{{ t("admin.orders.detail.delivery.corrected") }}</Badge>
      </CardTitle>
    </CardHeader>
    <CardContent class="grid gap-4">
      <dl class="grid gap-2 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-6" data-slot="active-destination">
        <dt class="text-muted-foreground">{{ t("admin.orders.detail.delivery.recipient") }}</dt>
        <dd>{{ nameOf(delivery.active) }}</dd>
        <dt class="text-muted-foreground">{{ t("admin.orders.detail.delivery.phone") }}</dt>
        <dd dir="ltr" class="justify-self-start">{{ phone(delivery.active.recipientPhone) }}</dd>
        <dt class="text-muted-foreground">{{ t("admin.orders.detail.delivery.address") }}</dt>
        <dd class="whitespace-pre-line">{{ province(delivery.active.province) }}, {{ delivery.active.city }}<br>{{ delivery.active.addressText }}</dd>
        <dt class="text-muted-foreground">{{ t("admin.orders.detail.delivery.postalCode") }}</dt>
        <dd dir="ltr" class="justify-self-start tabular-nums">{{ delivery.active.postalCode }}</dd>
      </dl>

      <section v-if="corrected" class="grid gap-2 border-t pt-4" data-slot="delivery-history" :aria-label="t('admin.orders.detail.delivery.history')">
        <h3 class="text-sm font-medium">{{ t("admin.orders.detail.delivery.history") }}</h3>
        <ol class="grid gap-3 text-sm">
          <li v-for="correction in delivery.corrections" :key="correction.id" class="bg-muted/50 grid gap-1 rounded-md p-3" data-slot="correction">
            <span class="font-medium">{{ correction.byName ? t("admin.orders.detail.delivery.correctionBy", { name: correction.byName, date: dateTime(correction.at) }) : t("admin.orders.detail.delivery.correctionAnon", { date: dateTime(correction.at) }) }}</span>
            <span class="text-muted-foreground">{{ nameOf(correction.destination) }} · <bdi dir="ltr">{{ phone(correction.destination.recipientPhone) }}</bdi></span>
            <span class="text-muted-foreground">{{ province(correction.destination.province) }}, {{ correction.destination.city }}, {{ correction.destination.addressText }}</span>
            <span>{{ t("admin.orders.detail.delivery.reason", { reason: correction.reason }) }}</span>
          </li>
          <li class="bg-muted/50 grid gap-1 rounded-md p-3" data-slot="original-destination">
            <span class="font-medium">{{ t("admin.orders.detail.delivery.original") }}</span>
            <span class="text-muted-foreground">{{ nameOf(delivery.original) }} · <bdi dir="ltr">{{ phone(delivery.original.recipientPhone) }}</bdi></span>
            <span class="text-muted-foreground">{{ province(delivery.original.province) }}, {{ delivery.original.city }}, {{ delivery.original.addressText }}</span>
          </li>
        </ol>
      </section>
    </CardContent>
  </Card>
</template>
