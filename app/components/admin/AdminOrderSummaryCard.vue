<script setup lang="ts">
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import type { AdminOrderDetail } from "~~/shared/schemas/admin-order-detail";

// Summary (admin-orders spec "Order detail layout"): merchandise, the discount code with its percentage, gift
// wrap, delivery with the threshold the order used and whether it was free, and the payable total. All values
// are the order's snapshot.
const props = defineProps<{ summary: AdminOrderDetail["summary"] }>();
const { t, money, num } = useAdminOrderFormat();
const thresholdReached = computed(() => props.summary.delivery.free);
</script>

<template>
  <Card data-slot="summary-card">
    <CardHeader><CardTitle><h2>{{ t("admin.orders.detail.summary.title") }}</h2></CardTitle></CardHeader>
    <CardContent>
      <dl class="grid grid-cols-[1fr_auto] gap-x-6 gap-y-2 text-sm">
        <dt class="text-muted-foreground">{{ t("admin.orders.detail.summary.merchandise") }}</dt>
        <dd class="tabular-nums">{{ money(summary.merchandiseToman) }}</dd>
        <template v-if="summary.discount">
          <dt class="text-muted-foreground">{{ t("admin.orders.detail.summary.discount", { code: summary.discount.code, percent: num(summary.discount.percentage) }) }}</dt>
          <dd class="tabular-nums" data-slot="summary-discount">− {{ money(summary.discount.toman) }}</dd>
        </template>
        <template v-if="summary.giftWrapToman !== null">
          <dt class="text-muted-foreground">{{ t("admin.orders.detail.summary.giftWrap") }}</dt>
          <dd class="tabular-nums">{{ money(summary.giftWrapToman) }}</dd>
        </template>
        <dt class="text-muted-foreground">
          {{ t("admin.orders.detail.summary.delivery") }}
          <span class="block text-xs">{{ t(thresholdReached ? "admin.orders.detail.summary.thresholdMet" : "admin.orders.detail.summary.thresholdNotMet", { amount: money(summary.delivery.thresholdToman) }) }}</span>
        </dt>
        <dd class="tabular-nums" data-slot="summary-delivery">{{ summary.delivery.free ? t("admin.orders.detail.summary.free") : money(summary.delivery.chargeToman) }}</dd>
        <dt class="border-t pt-2 font-medium">{{ t("admin.orders.detail.summary.total") }}</dt>
        <dd class="border-t pt-2 font-semibold tabular-nums" data-slot="summary-total">{{ money(summary.totalToman) }}</dd>
      </dl>
    </CardContent>
  </Card>
</template>
