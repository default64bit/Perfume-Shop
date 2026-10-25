<script setup lang="ts">
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import type { AdminOrderDetail } from "~~/shared/schemas/admin-order-detail";
import { errorKey } from "~~/shared/utils/shop-settings";

// The anchor the Next step card's "Open request" scrolls to. It shows the pending request read-only; deciding it
// (approve or reject) is the Cancellation requests slice.
const props = defineProps<{ request: NonNullable<AdminOrderDetail["cancellationRequest"]> }>();
const { t, te, dateTime } = useAdminOrderFormat();
const reasonKey = computed(() => `admin.orders.detail.request.reasons.${errorKey(props.request.reason)}`);
</script>

<template>
  <Card id="cancellation-request" tabindex="-1" class="outline-none" data-slot="cancellation-request-panel">
    <CardHeader><CardTitle><h2>{{ t("admin.orders.detail.request.title") }}</h2></CardTitle></CardHeader>
    <CardContent class="grid gap-2 text-sm">
      <p class="text-muted-foreground">{{ t("admin.orders.detail.request.requestedOn", { date: dateTime(request.requestedAt) }) }}</p>
      <p><span class="text-muted-foreground">{{ t("admin.orders.detail.request.reason") }}:</span> {{ te(reasonKey) ? t(reasonKey) : request.reason }}</p>
      <p v-if="request.note" class="whitespace-pre-line"><span class="text-muted-foreground">{{ t("admin.orders.detail.request.note") }}:</span> {{ request.note }}</p>
    </CardContent>
  </Card>
</template>
