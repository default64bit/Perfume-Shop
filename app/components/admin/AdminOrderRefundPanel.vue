<script setup lang="ts">
import { IconAlertTriangle } from "@tabler/icons-vue";
import { useQueryClient } from "@tanstack/vue-query";
import { toast } from "vue-sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import AdminOrderRecordTransferDialog from "~/components/admin/AdminOrderRecordTransferDialog.vue";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { ADMIN_ORDERS_KEY, useOrderMutations, useRevealDestination } from "~/composables/admin/useAdminOrders";
import type { AdminOrderDetail } from "~~/shared/schemas/admin-order-detail";
import type { RefundMethod, RevealedDestination } from "~~/shared/schemas/admin-refunds";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";
import { tehranToday } from "~~/shared/utils/tehran-time";

// The Refund panel (refunds spec): the whole payable total goes to one destination, chosen once. A wallet refund
// finishes at once. A bank transfer asks the shopper for a card or IBAN; the panel then shows that details were added
// (never the value), lets an admin with `view-refund-destinations` Reveal them (audited, shown for a minute, never
// cached), and records the transfer made outside the app. While no details exist the admin may still switch to the
// wallet. The server enforces every rule again, so a hidden button is only a convenience; two admins racing see
// "This order changed" and the order as it is now.
const props = defineProps<{ order: AdminOrderDetail; refund: NonNullable<AdminOrderDetail["refund"]> }>();
const { t, money, date } = useAdminOrderFormat();
const { refund: refundMutation, recordTransfer, switchToWallet } = useOrderMutations();
const reveal = useRevealDestination();
const queryClient = useQueryClient();
/** After a refused action: read the order, the lists and the badges again. */
const refresh = () => queryClient.invalidateQueries({ queryKey: ADMIN_ORDERS_KEY });

// --- choosing a method / switching to the wallet ------------------------------------------------------------
// The method stays set while the dialog closes, so the confirm still knows what it was asked to do.
const confirming = ref<RefundMethod | "switch">("wallet");
const open = ref(false);
const ask = (method: RefundMethod | "switch") => {
  confirming.value = method;
  open.value = true;
};
const working = computed(() => refundMutation.isPending.value || switchToWallet.isPending.value || recordTransfer.isPending.value);
const name = computed(() => `${props.order.customer.givenName} ${props.order.customer.familyName}`.trim());
const toWallet = computed(() => confirming.value === "wallet" || confirming.value === "switch");

/** The order changed under the admin: say so and read it again. */
async function stale() {
  open.value = false;
  recordOpen.value = false;
  toast.error(t("admin.orders.detail.refund.toast.stale"));
  await refresh();
}
/** Shared failure handling; true when handled. */
async function handled(error: unknown): Promise<boolean> {
  const parsed = parseApiError(error);
  if (["invalid_transition", "refund_already_completed", "refund_destination_missing"].includes(parsed.code ?? "") || parsed.status === 404) {
    await stale();
    return true;
  }
  if (parsed.status === 403) {
    open.value = recordOpen.value = false;
    await refresh();
    return true;
  }
  return parsed.status === 401;
}

async function confirm() {
  const method = confirming.value;
  try {
    if (method === "switch") await switchToWallet.mutateAsync({ id: props.order.id });
    else await refundMutation.mutateAsync({ id: props.order.id, body: { method, expectedState: props.order.state } });
    open.value = false;
    toast.success(t(method === "bank_transfer" ? "admin.orders.detail.refund.toast.bank" : method === "switch" ? "admin.orders.detail.refund.toast.switched" : "admin.orders.detail.refund.toast.wallet"));
  } catch (error) {
    open.value = false;
    if (!(await handled(error))) toast.error(t("admin.orders.detail.refund.toast.failed"));
  }
}

// --- recording the transfer -------------------------------------------------------------------------------
const recordOpen = ref(false);
const recordErrors = ref<Record<string, string[]>>({});
const chosenOn = computed(() => (props.refund.chosenAt ? tehranToday(new Date(props.refund.chosenAt)) : null));
async function confirmRecord(body: { externalReference: string; transferredOn: string }) {
  recordErrors.value = {};
  try {
    await recordTransfer.mutateAsync({ id: props.order.id, body });
    recordOpen.value = false;
    toast.success(t("admin.orders.detail.refund.toast.recorded"));
  } catch (error) {
    const fields = parseFieldErrors(error);
    if (parseApiError(error).code === "validation_failed" && Object.keys(fields).length > 0) recordErrors.value = fields;
    else if (!(await handled(error))) toast.error(t("admin.orders.detail.refund.toast.failed"));
  }
}

// --- the audited reveal ---------------------------------------------------------------------------------
// The value lives in this component's state only: no query cache, no storage. It hides after a minute, on demand,
// when the order changes and when the panel goes away.
const REVEAL_SECONDS = 60;
const revealed = ref<RevealedDestination | null>(null);
const copied = ref(false);
let hideTimer: ReturnType<typeof setTimeout> | undefined;
let copiedTimer: ReturnType<typeof setTimeout> | undefined;
const hide = () => {
  clearTimeout(hideTimer);
  revealed.value = null;
  copied.value = false;
};
async function show() {
  try {
    revealed.value = await reveal.mutateAsync({ id: props.order.id });
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, REVEAL_SECONDS * 1000);
  } catch (error) {
    if (!(await handled(error))) toast.error(t("admin.orders.detail.refund.revealFailed"));
  } finally {
    reveal.reset();
  }
}
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    copied.value = true;
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => (copied.value = false), 2000);
  } catch {
    // Copying is a convenience: the value stays on screen to select.
  }
}
watch(() => [props.order.id, props.refund.destination?.addedAt, props.order.state], hide);
onBeforeUnmount(() => {
  hide();
  clearTimeout(copiedTimer);
});

const statusLine = computed(() => {
  const { status, method, completedAt, reference, transferredOn } = props.refund;
  if (status === "awaiting_details") return t("admin.orders.detail.refund.status.awaitingDetails");
  if (status === "details_added") return t("admin.orders.detail.refund.status.detailsAdded");
  if (status === "completed" && completedAt) {
    if (method === "wallet") return t("admin.orders.detail.refund.status.completedWallet", { date: date(completedAt) });
    return reference ? t("admin.orders.detail.refund.status.completedBankRef", { date: date(transferredOn ? `${transferredOn}T12:00:00Z` : completedAt), reference }) : t("admin.orders.detail.refund.status.completedBank", { date: date(completedAt) });
  }
  return null;
});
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

      <section v-if="refund.destination && refund.method === 'bank_transfer'" class="grid gap-2" data-slot="refund-destination">
        <p class="font-medium" data-slot="refund-destination-line">{{ t(`admin.orders.detail.refund.details.${refund.destination.kind}`, { date: date(refund.destination.addedAt) }) }}</p>
        <div v-if="revealed" class="bg-muted/50 grid gap-2 rounded-md p-3" role="group" :aria-label="t('admin.orders.detail.refund.revealed.title')" data-slot="refund-revealed">
          <div class="grid gap-0.5">
            <span class="text-muted-foreground text-xs">{{ t(`admin.orders.detail.refund.revealed.${revealed.kind}`) }}</span>
            <span dir="ltr" class="justify-self-start font-mono font-medium tabular-nums" data-slot="revealed-value">{{ revealed.value }}</span>
          </div>
          <div class="grid gap-0.5">
            <span class="text-muted-foreground text-xs">{{ t("admin.orders.detail.refund.revealed.holder") }}</span>
            <span data-slot="revealed-holder">{{ revealed.holderName }}</span>
          </div>
          <p class="text-muted-foreground text-xs">{{ t("admin.orders.detail.refund.revealed.autoHide") }}</p>
          <div class="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" data-slot="refund-copy" @click="copy(revealed.value)">{{ copied ? t("admin.orders.detail.refund.copied") : t("admin.orders.detail.refund.copy") }}</Button>
            <Button type="button" variant="outline" size="sm" data-slot="refund-hide" @click="hide">{{ t("admin.orders.detail.refund.hide") }}</Button>
          </div>
        </div>
        <div v-else-if="refund.canReveal" class="flex">
          <Button type="button" variant="outline" size="sm" data-slot="refund-reveal" :loading="reveal.isPending.value" @click="show">{{ t("admin.orders.detail.refund.reveal") }}</Button>
        </div>
        <p v-else class="text-muted-foreground" data-slot="refund-no-reveal">{{ t("admin.orders.detail.refund.noRevealPermission") }}</p>
      </section>

      <div v-if="refund.canIssue && refund.status === 'choose'" class="flex flex-wrap gap-2" data-slot="refund-actions">
        <Button type="button" data-slot="refund-wallet" :disabled="working" @click="ask('wallet')">{{ t("admin.orders.detail.refund.toWallet") }}</Button>
        <Button type="button" variant="outline" data-slot="refund-bank" :disabled="working" @click="ask('bank_transfer')">{{ t("admin.orders.detail.refund.byBank") }}</Button>
      </div>
      <div v-else-if="refund.canIssue && (refund.status === 'awaiting_details' || refund.status === 'details_added')" class="grid gap-2" data-slot="refund-actions">
        <div class="flex flex-wrap gap-2">
          <Button type="button" data-slot="refund-record" :disabled="working || !refund.canRecordTransfer" @click="recordOpen = true">{{ t("admin.orders.detail.refund.recordTransfer") }}</Button>
          <Button v-if="refund.canSwitchToWallet" type="button" variant="outline" data-slot="refund-switch" :disabled="working" @click="ask('switch')">{{ t("admin.orders.detail.refund.switchToWallet") }}</Button>
        </div>
        <p v-if="!refund.canRecordTransfer" class="text-muted-foreground text-xs" data-slot="refund-record-note">{{ t("admin.orders.detail.refund.recordDisabledNote") }}</p>
      </div>
      <p v-else-if="refund.ownOrder && refund.status !== 'completed'" class="text-muted-foreground" data-slot="refund-own-order">{{ t("admin.orders.detail.refund.ownOrderNote") }}</p>
      <p v-else-if="!refund.canIssue && refund.status === 'choose'" class="text-muted-foreground" data-slot="refund-no-permission">{{ t("admin.orders.detail.refund.noPermission") }}</p>
    </CardContent>

    <AlertDialog v-model:open="open">
      <AlertDialogContent data-slot="refund-confirm-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{{ confirming === "switch" ? t("admin.orders.detail.refund.switchConfirm.title") : t(confirming === "wallet" ? "admin.orders.detail.refund.walletConfirm.title" : "admin.orders.detail.refund.bankConfirm.title") }}</AlertDialogTitle>
          <AlertDialogDescription>
            {{ confirming === "switch" ? t("admin.orders.detail.refund.switchConfirm.description", { amount: money(refund.amountToman), name }) : toWallet ? t("admin.orders.detail.refund.walletConfirm.description", { amount: money(refund.amountToman), name }) : t("admin.orders.detail.refund.bankConfirm.description", { amount: money(refund.amountToman), name }) }}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="working">{{ t("admin.orders.detail.refund.walletConfirm.cancel") }}</AlertDialogCancel>
          <AlertDialogAction :disabled="working" @click.prevent="confirm">{{ t(toWallet ? "admin.orders.detail.refund.walletConfirm.confirm" : "admin.orders.detail.refund.bankConfirm.confirm") }}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <AdminOrderRecordTransferDialog v-model:open="recordOpen" :amount-text="money(refund.amountToman)" :chosen-on="chosenOn" :pending="recordTransfer.isPending.value" :server-errors="recordErrors" @confirm="confirmRecord" />
  </Card>
</template>
