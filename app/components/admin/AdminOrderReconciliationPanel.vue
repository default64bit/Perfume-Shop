<script setup lang="ts">
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import AdminReconciliationTypeBadge from "~/components/admin/AdminReconciliationTypeBadge.vue";
import { Badge } from "@/components/ui/badge";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import type { AdminOrderCase } from "~~/shared/schemas/admin-order-detail";
import type { ReconciliationReason } from "~~/shared/schemas/admin-reconciliation";

// The order's payment cases (admin-orders spec: the conditional Reconciliation panel). Read-only: the decisions are taken
// in the case Sheet on the Payment reconciliation page, which an admin with `view-payment-reconciliation` reaches from
// each row. An open case blocks nothing on the order.
defineProps<{ cases: AdminOrderCase[]; canOpen: boolean }>();
const { t, money, dateTime, localePath } = useAdminOrderFormat();
const camel = (value: string) => value.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
</script>

<template>
  <Card id="reconciliation-panel" class="scroll-mt-20" data-slot="reconciliation-panel">
    <CardHeader><CardTitle><h2>{{ t("admin.orders.detail.reconciliation.title") }}</h2></CardTitle></CardHeader>
    <CardContent class="grid gap-3 text-sm">
      <p class="text-muted-foreground">{{ t("admin.orders.detail.reconciliation.intro") }}</p>
      <ul class="grid gap-2">
        <li v-for="item in cases" :key="item.id" class="flex flex-wrap items-center gap-x-3 gap-y-1" data-slot="reconciliation-case" :data-status="item.status">
          <AdminReconciliationTypeBadge :reason="(item.reason as ReconciliationReason)" />
          <Badge variant="outline">{{ t(`admin.reconciliation.sheet.status.${item.status}`) }}</Badge>
          <span class="tabular-nums">{{ money(item.expectedAmountToman) }}</span>
          <span class="text-muted-foreground">{{ dateTime(item.openedAt) }}</span>
          <span v-if="item.resolution" class="text-muted-foreground">{{ t(`admin.reconciliation.resolutions.${camel(item.resolution)}`) }}</span>
          <NuxtLink v-if="canOpen" :to="localePath(`/admin/payment-reconciliation?case=${item.id}`)" class="font-medium underline-offset-4 hover:underline" data-slot="reconciliation-link">{{ t("admin.orders.detail.reconciliation.open") }}</NuxtLink>
        </li>
      </ul>
    </CardContent>
  </Card>
</template>
