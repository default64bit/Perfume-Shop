<script setup lang="ts">
import { IconArrowLeft, IconGift, IconInfoCircle, IconPrinter } from "@tabler/icons-vue";
import { toast } from "vue-sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminOrderCorrectionDialog from "~/components/admin/AdminOrderCorrectionDialog.vue";
import AdminOrderDeliveryCard from "~/components/admin/AdminOrderDeliveryCard.vue";
import AdminOrderFlagBadges from "~/components/admin/AdminOrderFlagBadges.vue";
import AdminOrderItemsCard from "~/components/admin/AdminOrderItemsCard.vue";
import AdminOrderNextStepCard from "~/components/admin/AdminOrderNextStepCard.vue";
import AdminOrderPaymentCard from "~/components/admin/AdminOrderPaymentCard.vue";
import AdminOrderReconciliationPanel from "~/components/admin/AdminOrderReconciliationPanel.vue";
import AdminOrderRefundPanel from "~/components/admin/AdminOrderRefundPanel.vue";
import AdminOrderRequestPanel from "~/components/admin/AdminOrderRequestPanel.vue";
import AdminOrderSideCards from "~/components/admin/AdminOrderSideCards.vue";
import AdminOrderStateBadge from "~/components/admin/AdminOrderStateBadge.vue";
import AdminOrderSummaryCard from "~/components/admin/AdminOrderSummaryCard.vue";
import AdminOrderTimeline from "~/components/admin/AdminOrderTimeline.vue";
import AdminOrderTrackingDialog from "~/components/admin/AdminOrderTrackingDialog.vue";
import { useAdminBreadcrumbs } from "~/composables/admin/useAdminBreadcrumbs";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { useAdminOrder, useOrderMutations } from "~/composables/admin/useAdminOrders";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";
import type { PrimaryAction } from "~~/shared/utils/admin-order-next-step";

// One order (admin-orders spec "Order detail layout", "Fulfillment actions", "Pre-shipment delivery
// correction"): the header, a main column (Next step, the request panel, Items, Delivery, Summary, Payment)
// and a side column (Customer, Tracking, Timeline). Every action goes through the server with the state the
// page showed; a `409 invalid_transition` says the order changed and refetches. The server enforces every
// rule again, so hiding a control is only a convenience.
definePageMeta({ permission: "view-orders" });

const { t, num, money, dateTime, localePath } = useAdminOrderFormat();
const route = useRoute();
const { session } = useAuthSession();
const permissions = computed(() => (session.value?.loggedIn ? (session.value.user?.permissions ?? []) : []));
const can = (key: string) => permissions.value.includes(key);

const id = computed(() => String(route.params.orderId));
const query = useAdminOrder(id);
const order = computed(() => query.data.value);
const notFound = computed(() => query.isError.value && parseApiError(query.error.value).status === 404);
const numberText = computed(() => (order.value ? num(order.value.orderNumber) : ""));

// --- Back to the list the admin came from, keeping its filters ----------------------------------------
const LIST_PATH = /^\/(en\/)?admin\/(orders|cancellation-requests)(\/?(\?.*)?)$/;
const back = ref<{ to: string; key: "backOrders" | "backRequests" }>({ to: localePath("/admin/orders"), key: "backOrders" });
onMounted(() => {
  const previous = (history.state as { back?: unknown } | null)?.back;
  if (typeof previous === "string" && LIST_PATH.test(previous)) back.value = { to: previous, key: previous.includes("cancellation-requests") ? "backRequests" : "backOrders" };
});

// A queue row opens the order at its request panel (`#cancellation-request`): scroll there once the order is shown.
watch(
  () => order.value?.id,
  async (loaded) => {
    if (!loaded || route.hash !== "#cancellation-request") return;
    await nextTick();
    document.getElementById("cancellation-request")?.scrollIntoView({ block: "start", behavior: "auto" });
  },
  { immediate: true },
);

// --- the breadcrumb -------------------------------------------------------------------------------
const breadcrumbs = useAdminBreadcrumbs();
watchEffect(() =>
  breadcrumbs.set([
    { labelKey: "admin.nav.groups.sales" },
    { labelKey: "admin.nav.items.orders", to: localePath("/admin/orders") },
    { label: order.value ? t("admin.orders.detail.crumb", { number: numberText.value }) : t("admin.orders.detail.loadingTitle") },
  ]),
);
onBeforeUnmount(() => breadcrumbs.set(null));
useHead({ title: () => (order.value ? t("admin.orders.detail.title", { number: numberText.value }) : t("admin.nav.items.orders")) });

// --- actions --------------------------------------------------------------------------------------
const { transition, editTracking, correct } = useOrderMutations();
const trackingMode = ref<"ship" | "edit">("edit");
const trackingOpen = ref(false);
const deliverOpen = ref(false);
const correctionOpen = ref(false);
const correctionErrors = ref<Record<string, string[]>>({});
const pending = computed(() => transition.isPending.value);

/** The order changed under the admin: say so, close what is open and show it as it is now. */
function stale() {
  trackingOpen.value = deliverOpen.value = correctionOpen.value = false;
  toast.error(t("admin.orders.detail.toast.stale"));
  void query.refetch();
}
/** Shared failure handling; returns true when the error was handled. */
function handleError(error: unknown): boolean {
  const parsed = parseApiError(error);
  if (parsed.code === "invalid_transition" || parsed.status === 404) {
    stale();
    return true;
  }
  if (parsed.code === "cancellation_pending") {
    trackingOpen.value = false;
    toast.error(t("admin.orders.detail.toast.requestPending"));
    void query.refetch();
    return true;
  }
  if (parsed.status === 403) {
    // The shell toasts the lost permission; show the page as this admin may now see it.
    void query.refetch();
    return true;
  }
  return parsed.status === 401;
}

async function move(to: "processing" | "shipped" | "delivered", trackingCode?: string | null) {
  if (!order.value) return;
  try {
    await transition.mutateAsync({ id: id.value, body: { to, expectedState: order.value.state, ...(to === "shipped" ? { trackingCode: trackingCode ?? null } : {}) } });
    toast.success(t(`admin.orders.detail.toast.${to}`));
    trackingOpen.value = deliverOpen.value = false;
  } catch (error) {
    if (!handleError(error)) toast.error(t("admin.orders.detail.toast.failed"));
  }
}

function onPrimary(action: PrimaryAction) {
  if (action === "startProcessing") void move("processing");
  else if (action === "markShipped") {
    trackingMode.value = "ship";
    trackingOpen.value = true;
  } else deliverOpen.value = true;
}
function openEditTracking() {
  trackingMode.value = "edit";
  trackingOpen.value = true;
}

async function confirmTracking(code: string | null) {
  if (trackingMode.value === "ship") return move("shipped", code);
  try {
    await editTracking.mutateAsync({ id: id.value, trackingCode: code });
    toast.success(t(code ? "admin.orders.detail.toast.trackingSaved" : "admin.orders.detail.toast.trackingRemoved"));
    trackingOpen.value = false;
  } catch (error) {
    if (!handleError(error)) toast.error(t("admin.orders.detail.toast.failed"));
  }
}

async function confirmCorrection(body: Record<string, unknown>) {
  correctionErrors.value = {};
  try {
    await correct.mutateAsync({ id: id.value, body });
    toast.success(t("admin.orders.detail.toast.corrected"));
    correctionOpen.value = false;
  } catch (error) {
    const fields = parseFieldErrors(error);
    if (parseApiError(error).code === "validation_failed" && Object.keys(fields).length > 0) correctionErrors.value = fields;
    else if (!handleError(error)) toast.error(t("admin.orders.detail.toast.failed"));
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div v-if="notFound" role="alert" class="grid justify-items-center gap-2 rounded-lg border p-10 text-center" data-slot="order-not-found">
      <h1 class="text-xl font-semibold">{{ t("admin.orders.detail.notFound.title") }}</h1>
      <p class="text-muted-foreground text-sm">{{ t("admin.orders.detail.notFound.description") }}</p>
      <Button as-child variant="outline" class="mt-2"><NuxtLink :to="localePath('/admin/orders')">{{ t("admin.orders.detail.notFound.back") }}</NuxtLink></Button>
    </div>

    <template v-else>
      <div>
        <Button as-child variant="ghost" size="sm" class="-ms-2">
          <NuxtLink :to="back.to" data-slot="back-link"><IconArrowLeft class="rtl:rotate-180" aria-hidden="true" />{{ t(`admin.orders.detail.${back.key}`) }}</NuxtLink>
        </Button>
      </div>

      <AdminPageHeader :title="order ? t('admin.orders.detail.title', { number: numberText }) : t('admin.orders.detail.loadingTitle')" :icon="ADMIN_NAV_ICONS.orders">
        <template v-if="order" #actions>
          <Button v-if="order.allowedActions.correctDelivery" type="button" variant="outline" data-slot="correct-delivery" @click="correctionOpen = true">{{ t("admin.orders.detail.actions.correctDelivery") }}</Button>
          <Button v-if="order.allowedActions.editTracking" type="button" variant="outline" data-slot="edit-tracking" @click="openEditTracking">{{ t("admin.orders.detail.actions.editTracking") }}</Button>
          <Button as-child variant="outline">
            <NuxtLink :to="localePath(`/admin/orders/${order.id}/print`)" data-slot="print-slip"><IconPrinter aria-hidden="true" />{{ t("admin.orders.detail.actions.printSlip") }}</NuxtLink>
          </Button>
        </template>
        <template v-if="order" #toolbar>
          <div class="flex flex-wrap items-center gap-2 text-sm" data-slot="order-badges">
            <AdminOrderStateBadge :state="order.state" />
            <AdminOrderFlagBadges :flags="order.flags.filter((flag) => flag !== 'gift-wrap')" />
            <TooltipProvider v-if="order.giftWrap.selected">
              <span class="inline-flex items-center gap-1" data-slot="gift-chip">
                <span class="bg-status-processing text-status-processing-foreground inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium"><IconGift class="size-3.5" aria-hidden="true" />{{ t("admin.orders.detail.giftChip") }}</span>
                <Tooltip>
                  <TooltipTrigger as-child>
                    <button type="button" class="text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-sm focus-visible:ring-2 focus-visible:outline-none" :aria-label="t('admin.orders.detail.giftInfoLabel')" aria-describedby="gift-info" data-slot="gift-info">
                      <IconInfoCircle class="size-4" aria-hidden="true" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>{{ t("admin.orders.detail.giftInfo", { fee: money(order.giftWrap.feeToman) }) }}</TooltipContent>
                </Tooltip>
                <span id="gift-info" class="sr-only">{{ t("admin.orders.detail.giftInfo", { fee: money(order.giftWrap.feeToman) }) }}</span>
              </span>
            </TooltipProvider>
            <span class="text-muted-foreground">{{ t("admin.orders.detail.placed", { date: dateTime(order.createdAt) }) }}</span>
          </div>
        </template>
      </AdminPageHeader>

      <p v-if="order && !order.canFulfill" class="text-muted-foreground text-sm" data-slot="view-only-note">{{ t("admin.orders.detail.viewOnlyNote") }}</p>

      <div v-if="query.isError.value && !order" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4" data-slot="order-load-error">
        <p class="text-sm font-medium">{{ t("admin.orders.detail.loadError") }}</p>
        <Button type="button" variant="outline" size="sm" @click="query.refetch()">{{ t("admin.shell.retry") }}</Button>
      </div>
      <div v-else-if="!order" class="grid gap-4" data-slot="order-loading" aria-busy="true">
        <Skeleton class="h-24 w-full" />
        <Skeleton class="h-64 w-full" />
      </div>

      <div v-else class="@container" :class="query.isFetching.value ? 'opacity-80' : undefined">
        <div class="grid items-start gap-4 @[900px]:grid-cols-[minmax(0,1fr)_22rem]">
          <div class="grid min-w-0 gap-4" data-slot="order-main">
            <AdminOrderNextStepCard :order="order" :pending="pending" @action="onPrimary" />
            <AdminOrderRequestPanel v-if="order.cancellationRequests.length > 0" :requests="order.cancellationRequests" :review="order.review" :order-number="numberText" :total-toman="order.summary.totalToman" />
            <AdminOrderRefundPanel v-if="order.refund" :order="order" :refund="order.refund" />
            <AdminOrderReconciliationPanel v-if="order.reconciliation.length > 0" :cases="order.reconciliation" :can-open="order.canOpenReconciliation" />
            <AdminOrderItemsCard :items="order.items" />
            <AdminOrderDeliveryCard :delivery="order.delivery" />
            <AdminOrderSummaryCard :summary="order.summary" />
            <AdminOrderPaymentCard :payment="order.payment" />
          </div>
          <div class="grid min-w-0 gap-4" data-slot="order-side">
            <AdminOrderSideCards :customer="order.customer" :tracking="order.tracking" :can-view-users="can('view-users')" :can-view-wallets="can('view-wallets')" />
            <AdminOrderTimeline :entries="order.timeline" />
          </div>
        </div>

        <AdminOrderTrackingDialog v-model:open="trackingOpen" :mode="trackingMode" :order-number="numberText" :initial-code="order.tracking?.code ?? null" :pending="pending || editTracking.isPending.value" @confirm="confirmTracking" />
        <AdminOrderCorrectionDialog v-model:open="correctionOpen" :destination="order.delivery.active" :pending="correct.isPending.value" :server-errors="correctionErrors" @confirm="confirmCorrection" />
        <AlertDialog v-model:open="deliverOpen">
          <AlertDialogContent data-slot="order-deliver-dialog">
            <AlertDialogHeader>
              <AlertDialogTitle>{{ t("admin.orders.detail.dialogs.deliver.title", { number: numberText }) }}</AlertDialogTitle>
              <AlertDialogDescription>{{ t("admin.orders.detail.dialogs.deliver.description") }}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel :disabled="pending">{{ t("admin.orders.detail.dialogs.cancel") }}</AlertDialogCancel>
              <AlertDialogAction :disabled="pending" @click.prevent="move('delivered')">{{ t("admin.orders.detail.dialogs.deliver.confirm") }}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </template>
  </div>
</template>
