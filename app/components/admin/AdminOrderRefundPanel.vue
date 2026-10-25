<script setup lang="ts">
import { IconAlertTriangle } from "@tabler/icons-vue";
import { useQueryClient } from "@tanstack/vue-query";
import { toast } from "vue-sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { ADMIN_ORDERS_KEY, useOrderMutations } from "~/composables/admin/useAdminOrders";
import type { AdminOrderDetail } from "~~/shared/schemas/admin-order-detail";
import type { RefundMethod } from "~~/shared/schemas/admin-refunds";
import { parseApiError } from "~~/shared/utils/api-error-client";

// The Refund panel (refunds spec "The admin chooses the method", "Wallet refund", "Bank transfer"): the whole
// payable total goes to one destination, chosen once. A wallet refund finishes at once; a bank transfer asks
// the shopper for their details by text. Recording the transfer, revealing the details and switching to the
// wallet belong to the bank-transfer slice. The server enforces every rule again, so a hidden button is only a
// convenience; two admins racing see "This order changed" and the order as it is now.
const props = defineProps<{ order: AdminOrderDetail; refund: NonNullable<AdminOrderDetail["refund"]> }>();
const { t, money, date } = useAdminOrderFormat();
const { refund: refundMutation } = useOrderMutations();
const queryClient = useQueryClient();
/** After a refused action: read the order, the lists and the badges again. */
const refresh = () => queryClient.invalidateQueries({ queryKey: ADMIN_ORDERS_KEY });

// The method stays set while the dialog closes, so the confirm still knows what it was asked to do.
const confirming = ref<RefundMethod>("wallet");
const open = ref(false);
const ask = (method: RefundMethod) => {
  confirming.value = method;
  open.value = true;
};
const working = computed(() => refundMutation.isPending.value);
const name = computed(() => `${props.order.customer.givenName} ${props.order.customer.familyName}`.trim());
const statusLine = computed(() => {
  const { status, method, completedAt } = props.refund;
  if (status === "awaiting_details") return t("admin.orders.detail.refund.status.awaitingDetails");
  if (status === "details_added") return t("admin.orders.detail.refund.status.detailsAdded");
  if (status === "completed" && completedAt) return t(method === "wallet" ? "admin.orders.detail.refund.status.completedWallet" : "admin.orders.detail.refund.status.completedBank", { date: date(completedAt) });
  return null;
});

async function confirm() {
  const method = confirming.value;
  try {
    await refundMutation.mutateAsync({ id: props.order.id, body: { method, expectedState: props.order.state } });
    open.value = false;
    toast.success(t(method === "wallet" ? "admin.orders.detail.refund.toast.wallet" : "admin.orders.detail.refund.toast.bank"));
  } catch (error) {
    const parsed = parseApiError(error);
    open.value = false;
    if (parsed.code === "invalid_transition" || parsed.code === "refund_already_completed" || parsed.status === 404) {
      toast.error(t("admin.orders.detail.refund.toast.stale"));
      await refresh();
    } else if (parsed.status === 403) await refresh();
    else if (parsed.status !== 401) toast.error(t("admin.orders.detail.refund.toast.failed"));
  }
}
</script>

<template>
  <Card id="refund-panel" class="scroll-mt-20" data-slot="refund-panel" :data-status="refund.status">
    <CardHeader><CardTitle><h2>{{ t("admin.orders.detail.refund.title") }}</h2></CardTitle></CardHeader>
    <CardContent class="grid gap-4 text-sm">
      <p class="text-base font-medium" data-slot="refund-amount">{{ t("admin.orders.detail.refund.amount", { amount: money(refund.amountToman) }) }}</p>
      <p v-if="refund.status === 'choose'" class="text-muted-foreground">{{ t("admin.orders.detail.refund.intro") }}</p>
      <p v-if="refund.purchaserDisabled && refund.status !== 'completed'" role="note" class="flex items-start gap-2 rounded-md border border-amber-500/50 bg-amber-50 p-3 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100" data-slot="refund-disabled-warning">
        <IconAlertTriangle class="mt-0.5 size-4 shrink-0" aria-hidden="true" />{{ t("admin.orders.detail.refund.disabledWarning") }}
      </p>
      <p v-if="statusLine" data-slot="refund-status">{{ statusLine }}</p>

      <div v-if="refund.canIssue && refund.status === 'choose'" class="flex flex-wrap gap-2" data-slot="refund-actions">
        <Button type="button" data-slot="refund-wallet" :disabled="working" @click="ask('wallet')">{{ t("admin.orders.detail.refund.toWallet") }}</Button>
        <Button type="button" variant="outline" data-slot="refund-bank" :disabled="working" @click="ask('bank_transfer')">{{ t("admin.orders.detail.refund.byBank") }}</Button>
      </div>
      <p v-else-if="refund.ownOrder && refund.status !== 'completed'" class="text-muted-foreground" data-slot="refund-own-order">{{ t("admin.orders.detail.refund.ownOrderNote") }}</p>
      <p v-else-if="!refund.canIssue && refund.status === 'choose'" class="text-muted-foreground" data-slot="refund-no-permission">{{ t("admin.orders.detail.refund.noPermission") }}</p>
    </CardContent>

    <AlertDialog v-model:open="open">
      <AlertDialogContent data-slot="refund-confirm-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t(confirming === "wallet" ? "admin.orders.detail.refund.walletConfirm.title" : "admin.orders.detail.refund.bankConfirm.title") }}</AlertDialogTitle>
          <AlertDialogDescription>{{ confirming === "wallet" ? t("admin.orders.detail.refund.walletConfirm.description", { amount: money(refund.amountToman), name }) : t("admin.orders.detail.refund.bankConfirm.description", { amount: money(refund.amountToman), name }) }}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="working">{{ t("admin.orders.detail.refund.walletConfirm.cancel") }}</AlertDialogCancel>
          <AlertDialogAction :disabled="working" @click.prevent="confirm">{{ t(confirming === "wallet" ? "admin.orders.detail.refund.walletConfirm.confirm" : "admin.orders.detail.refund.bankConfirm.confirm") }}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </Card>
</template>
