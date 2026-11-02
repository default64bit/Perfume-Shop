<script setup lang="ts">
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import type { AdminOrderDetail } from "~~/shared/schemas/admin-order-detail";

// Payment (admin-orders spec "Order detail layout"): the wallet hold or debit, the bank intent with its
// deadline and redirects used, every attempt with status, time and the provider's reference, and the
// discount reservation. Read only; the admin never triggers a provider call from here.
defineProps<{ payment: AdminOrderDetail["payment"] }>();
const { t, money, num, dateTime } = useAdminOrderFormat();

// Whole class names so the Tailwind scanner sees each: succeeded green, failed red, waiting amber, superseded neutral.
const ATTEMPT_TONE: Record<string, string> = {
  succeeded: "bg-status-delivered text-status-delivered-foreground",
  failed: "bg-status-cancelled text-status-cancelled-foreground",
  redirected: "bg-status-pending text-status-pending-foreground",
  pending: "bg-status-pending text-status-pending-foreground",
  created: "bg-status-pending text-status-pending-foreground",
};
const NEUTRAL = "bg-status-expired text-status-expired-foreground";
</script>

<template>
  <Card data-slot="payment-card">
    <CardHeader><CardTitle><h2>{{ t("admin.orders.detail.payment.title") }}</h2></CardTitle></CardHeader>
    <CardContent class="grid gap-4 text-sm">
      <p v-if="!payment.wallet && !payment.bank" class="text-muted-foreground" data-slot="payment-none">{{ t("admin.orders.detail.payment.none") }}</p>

      <section v-if="payment.wallet" class="grid gap-1" data-slot="wallet-payment">
        <div class="flex items-center justify-between gap-3">
          <span class="font-medium">{{ t("admin.orders.detail.payment.wallet") }}</span>
          <span class="tabular-nums">{{ money(payment.wallet.amountToman) }}</span>
        </div>
        <span class="text-muted-foreground">{{ t(`admin.orders.detail.payment.walletStatus.${payment.wallet.status}`) }}</span>
      </section>

      <section v-if="payment.bank" class="grid gap-2" data-slot="bank-payment">
        <div class="flex items-center justify-between gap-3">
          <span class="font-medium">{{ t("admin.orders.detail.payment.bank") }}</span>
          <span class="tabular-nums">{{ money(payment.bank.amountToman) }}</span>
        </div>
        <p class="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{{ t("admin.orders.detail.payment.deadline", { date: dateTime(payment.bank.deadlineAt) }) }}</span>
          <Badge v-if="payment.bank.deadlinePassed" class="bg-status-pending text-status-pending-foreground" data-slot="deadline-passed">{{ t("admin.orders.detail.payment.deadlinePassed") }}</Badge>
          <span data-slot="redirects">{{ t("admin.orders.detail.payment.redirects", { used: num(payment.bank.redirectsUsed), limit: num(payment.bank.redirectLimit) }) }}</span>
        </p>
        <h3 class="text-xs font-medium">{{ t("admin.orders.detail.payment.attempts") }}</h3>
        <p v-if="payment.bank.attempts.length === 0" class="text-muted-foreground">{{ t("admin.orders.detail.payment.noAttempts") }}</p>
        <ol v-else class="grid gap-2">
          <li v-for="attempt in payment.bank.attempts" :key="attempt.id" class="bg-muted/50 flex flex-wrap items-center justify-between gap-2 rounded-md p-2" data-slot="attempt">
            <span class="flex items-center gap-2">
              <span class="font-medium">{{ t("admin.orders.detail.payment.attempt", { n: num(attempt.sequence) }) }}</span>
              <Badge :class="ATTEMPT_TONE[attempt.status] ?? NEUTRAL" :data-status="attempt.status">{{ t(`admin.orders.detail.payment.attemptStatus.${attempt.status}`) }}</Badge>
            </span>
            <span class="text-muted-foreground text-xs">
              {{ dateTime(attempt.at) }}
              <template v-if="attempt.providerReference"> · {{ t("admin.orders.detail.payment.reference", { value: attempt.providerReference }) }}</template>
            </span>
          </li>
        </ol>
      </section>

      <section v-if="payment.discountReservation" class="flex items-center justify-between gap-3" data-slot="discount-reservation">
        <span class="font-medium">{{ t("admin.orders.detail.payment.discountReservation") }}</span>
        <span class="text-muted-foreground">{{ t(`admin.orders.detail.payment.reservation.${payment.discountReservation}`) }}</span>
      </section>
    </CardContent>
  </Card>
</template>
