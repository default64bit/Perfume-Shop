<script setup lang="ts">
import { toast } from "vue-sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import AdminOrderRejectDialog from "~/components/admin/AdminOrderRejectDialog.vue";
import { useCancellationDecisions } from "~/composables/admin/useAdminCancellationRequests";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import type { AdminOrderDetail } from "~~/shared/schemas/admin-order-detail";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { errorKey } from "~~/shared/utils/shop-settings";

// The Cancellation request panel (admin-cancellation-requests spec "Decisions happen on the order detail"): every
// request of the order, and Approve and Reject on the pending one for a reviewer who did not buy the order. It is
// also the target of the Next step card's "Open request" and of a queue row. Two reviewers racing is normal: the
// loser sees "Another admin decided this request." and the page shows the order as it is now.
const props = defineProps<{ requests: AdminOrderDetail["cancellationRequests"]; review: AdminOrderDetail["review"]; orderNumber: string; totalToman: number }>();
const { t, te, money, dateTime } = useAdminOrderFormat();
const { approve, reject, refresh } = useCancellationDecisions();

const pendingRequest = computed(() => props.requests.find((request) => request.status === "pending"));
const approveOpen = ref(false);
const rejectOpen = ref(false);
const working = computed(() => approve.isPending.value || reject.isPending.value);

const reasonLabel = (reason: string) => {
  const key = `admin.orders.detail.request.reasons.${errorKey(reason)}`;
  return te(key) ? t(key) : reason;
};

/** Someone else was first, or the order moved on: say so and read everything again. */
async function stale() {
  approveOpen.value = rejectOpen.value = false;
  toast.error(t("admin.orders.detail.request.toast.decided"));
  await refresh();
}
function fail(error: unknown) {
  const parsed = parseApiError(error);
  if (parsed.code === "request_already_decided" || parsed.code === "invalid_transition" || parsed.status === 404) void stale();
  else if (parsed.status === 403) {
    approveOpen.value = rejectOpen.value = false;
    void refresh();
  } else if (parsed.status !== 401) toast.error(t("admin.orders.detail.request.toast.failed"));
}

async function confirmApprove() {
  if (!pendingRequest.value) return;
  try {
    await approve.mutateAsync(pendingRequest.value.id);
    approveOpen.value = false;
    toast.success(t("admin.orders.detail.request.toast.approved"));
  } catch (error) {
    fail(error);
  }
}
async function confirmReject(reason: string) {
  if (!pendingRequest.value) return;
  try {
    await reject.mutateAsync({ id: pendingRequest.value.id, reason });
    rejectOpen.value = false;
    toast.success(t("admin.orders.detail.request.toast.rejected"));
  } catch (error) {
    fail(error);
  }
}
</script>

<template>
  <Card id="cancellation-request" tabindex="-1" class="scroll-mt-20 outline-none" data-slot="cancellation-request-panel">
    <CardHeader><CardTitle><h2>{{ t(requests.length > 1 ? "admin.orders.detail.request.titleMany" : "admin.orders.detail.request.title") }}</h2></CardTitle></CardHeader>
    <CardContent class="grid gap-4 text-sm">
      <ol class="grid gap-3">
        <li v-for="request in requests" :key="request.id" class="bg-muted/50 grid gap-1 rounded-md p-3" :data-status="request.status" data-slot="request-item">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-medium">{{ reasonLabel(request.reason) }}</span>
            <Badge
              :class="request.status === 'pending' ? 'bg-status-pending text-status-pending-foreground' : request.status === 'approved' ? 'bg-status-delivered text-status-delivered-foreground' : 'bg-status-cancelled text-status-cancelled-foreground'"
              data-slot="request-status"
            >{{ t(`admin.orders.detail.request.status.${request.status}`) }}</Badge>
          </div>
          <p class="text-muted-foreground">{{ t("admin.orders.detail.request.requestedOn", { date: dateTime(request.requestedAt) }) }}</p>
          <p v-if="request.note" class="whitespace-pre-line"><span class="text-muted-foreground">{{ t("admin.orders.detail.request.note") }}:</span> {{ request.note }}</p>
          <p v-if="request.decidedAt" class="text-muted-foreground">
            {{ request.decidedByName ? t("admin.orders.detail.request.decidedBy", { name: request.decidedByName, date: dateTime(request.decidedAt) }) : t("admin.orders.detail.request.decidedByAnon", { date: dateTime(request.decidedAt) }) }}
          </p>
          <p v-if="request.rejectionReason" class="whitespace-pre-line" data-slot="request-rejection">{{ t("admin.orders.detail.request.rejectionReason", { reason: request.rejectionReason }) }}</p>
        </li>
      </ol>

      <div v-if="review.canDecide && pendingRequest" class="flex flex-wrap gap-2" data-slot="request-actions">
        <Button type="button" data-slot="request-approve" :disabled="working" @click="approveOpen = true">{{ t("admin.orders.detail.request.approve") }}</Button>
        <Button type="button" variant="outline" data-slot="request-reject" :disabled="working" @click="rejectOpen = true">{{ t("admin.orders.detail.request.reject") }}</Button>
      </div>
      <p v-else-if="review.ownOrder && pendingRequest" class="text-muted-foreground" data-slot="request-own-order">{{ t("admin.orders.detail.request.ownOrderNote") }}</p>
    </CardContent>

    <AlertDialog v-model:open="approveOpen">
      <AlertDialogContent data-slot="request-approve-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t("admin.orders.detail.request.approveDialog.title", { number: orderNumber }) }}</AlertDialogTitle>
          <AlertDialogDescription>{{ t("admin.orders.detail.request.approveDialog.description", { amount: money(totalToman) }) }}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="working">{{ t("admin.orders.detail.request.approveDialog.keep") }}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" :disabled="working" @click.prevent="confirmApprove">{{ t("admin.orders.detail.request.approveDialog.confirm") }}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <AdminOrderRejectDialog v-model:open="rejectOpen" :pending="reject.isPending.value" @confirm="confirmReject" />
  </Card>
</template>
