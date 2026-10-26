<script setup lang="ts">
// The order dialog (profile spec "Order dialog"; Figma `Profile / Order` 130:6249): a dialog from `lg` up and
// a drawer below, over the Orders list. It reads the order on its own (skeleton, "Order not found", inline
// Retry) and shows its actions only from the server's flags: Continue payment and Cancel order for a pending
// order, "Contact the shop" after shipment, the ended note for an order that ended unpaid. Cancel asks
// inside the footer rather than in a second dialog (dialogs never stack). Any `409` means the order moved on:
// the dialog and the list read again and say so. A failed action shows an inline footer error and is never
// retried automatically. "Request cancellation" (a paid or processing order, from the server's flag) replaces
// the dialog's content with the request form as a second step with Back; a pending or rejected request and
// the three-request limit are shown from the order's own data.
import type { OrderState } from "~~/shared/constants/database-enums";
import { CANCELLATION_REQUEST_LIMIT, type CancellationRequestBody } from "~~/shared/schemas/cancellation-requests";
import { formatDate } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { Skeleton } from "@/components/ui/skeleton";

const props = defineProps<{ orderId: string; filter: OrderState | null }>();
const emit = defineEmits<{ close: [] }>();
const { t, locale } = useI18n();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));

const detail = useProfileOrder(() => props.orderId);
const refreshOrders = useRefreshOrders();
const payment = usePaymentContinue(() => props.orderId);
const orderCancel = useOrderCancel(() => props.orderId);
const cancellationRequest = useCancellationRequest(() => props.orderId);
const refundDestination = useRefundDestination(() => props.orderId);
const returnDestination = useRefundDestination(() => props.orderId, "return");
const siteInfo = useSiteInfo();

const order = detail.order;
const title = computed(() => (order.value ? t("profile.orders.dialog.title", { number: toLocaleDigits(String(order.value.orderNumber), lang.value) }) : t("profile.orders.dialog.titleLoading")));
const description = computed(() => (order.value ? formatDate(order.value.createdAt, lang.value) : t("profile.orders.dialog.loading")));

const confirming = ref(false);
const contactOpen = ref(false);
const error = ref<"changed" | "failed" | "startFailed" | "inProgress" | null>(null);
const step = ref<"detail" | "request" | "refund">("detail");
const refundError = ref<"failed" | null>(null);
const refundFieldErrors = ref<Record<string, string[]>>({});
const requestError = ref<"failed" | "invalid" | null>(null);
// Another order starts the footer afresh; a new state of this one only closes the question (its error,
// "This order changed", is exactly what the new state explains).
watch(
  () => props.orderId,
  () => {
    confirming.value = false;
    error.value = null;
    step.value = "detail";
    requestError.value = null;
    refundError.value = null;
    refundFieldErrors.value = {};
  },
);
watch(
  () => order.value?.state,
  () => (confirming.value = false),
);

/** What the footer shows, from the flags and the state. */
const footer = computed<"actions" | "request" | "refund" | "limit" | "help" | "ended" | null>(() => {
  const value = order.value;
  if (!value) return null;
  if (step.value !== "detail") return null;
  // The shop confirmed a bank payment for an ended order and will return it: the same form, whatever the order's state.
  if (value.flags.needsReturnDestination || value.flags.canChangeReturnDestination) return "refund";
  if (value.state === "cancelled" && (value.flags.needsRefundDestination || value.flags.canChangeRefundDestination)) return "refund";
  if (value.state === "paid" || value.state === "processing") {
    if (value.flags.canRequestCancellation) return "request";
    const request = value.cancellationRequest;
    return request && request.status !== "pending" && request.count >= CANCELLATION_REQUEST_LIMIT ? "limit" : null;
  }
  if (value.state === "pending_payment") return value.flags.canContinue || value.flags.canCancel ? "actions" : null;
  if (value.state === "shipped" || value.state === "delivered") return "help";
  if (value.state === "expired" || (value.state === "cancelled" && value.paymentLabel === "not_paid")) return "ended";
  return null;
});

async function changed() {
  error.value = "changed";
  confirming.value = false;
  await refreshOrders();
}

async function continuePayment() {
  error.value = null;
  const outcome = await payment.start();
  if (outcome.status === "not_payable") await changed();
  else if (outcome.status === "start_failed") error.value = "startFailed";
  else if (outcome.status === "failed") error.value = "failed";
}

async function confirmCancel() {
  error.value = null;
  const outcome = await orderCancel.cancel();
  if (outcome.status === "cancelled") {
    confirming.value = false;
    await refreshOrders();
  } else if (outcome.status === "in_progress") {
    confirming.value = false;
    error.value = "inProgress";
    await refreshOrders();
  } else if (outcome.status === "not_cancellable") await changed();
  else error.value = "failed";
}

async function sendRequest(body: CancellationRequestBody) {
  requestError.value = null;
  const outcome = await cancellationRequest.send(body);
  if (outcome.status === "sent") {
    step.value = "detail";
    error.value = null;
    await refreshOrders();
  } else if (outcome.status === "changed") {
    step.value = "detail";
    await changed();
  } else requestError.value = outcome.status === "invalid" ? "invalid" : "failed";
}

/** The return of money the bank kept (a reconciliation case asked for details) rather than a refund of a cancelled order. */
const isReturn = computed(() => Boolean(order.value && (order.value.flags.needsReturnDestination || order.value.flags.canChangeReturnDestination)));
const destination = computed(() => (isReturn.value ? returnDestination : refundDestination));

async function saveRefundDetails(body: { kind: string; value: string; holderName: string }) {
  refundError.value = null;
  refundFieldErrors.value = {};
  const outcome = await destination.value.save(body);
  if (outcome.status === "saved") {
    step.value = "detail";
    error.value = null;
    await refreshOrders();
  } else if (outcome.status === "changed") {
    step.value = "detail";
    await changed();
  } else if (outcome.status === "invalid") refundFieldErrors.value = outcome.fieldErrors;
  else refundError.value = "failed";
}

const button =
  "rounded-shop-pill focus-visible:ring-shop-ring ring-offset-shop-popover inline-flex h-10.25 items-center justify-center px-5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-offset-2";
</script>

<template>
  <ResponsiveDialog
    :open="true"
    :title="title"
    :description="description"
    :close-label="t('profile.orders.dialog.close')"
    readonly-body
    class="lg:w-[min(560px,calc(100vw-2rem))]"
    @update:open="(value: boolean) => !value && emit('close')"
  >
    <div data-slot="order-dialog" :aria-busy="detail.isPending.value || undefined">
      <template v-if="detail.isPending.value">
        <p class="sr-only" role="status">{{ t("profile.orders.dialog.loading") }}</p>
        <div data-slot="order-dialog-skeleton" aria-hidden="true" class="flex animate-pulse flex-col gap-4 motion-reduce:animate-none">
          <Skeleton class="h-6 w-40 rounded-full" />
          <Skeleton class="h-20 w-full rounded-2xl" />
          <Skeleton class="h-24 w-full rounded-2xl" />
          <Skeleton class="h-32 w-full rounded-2xl" />
        </div>
      </template>
      <div v-else-if="detail.notFound.value" data-slot="order-not-found" class="flex flex-col items-start gap-3">
        <h3 class="text-shop-ink text-base font-semibold">{{ t("profile.orders.dialog.notFound.title") }}</h3>
        <p class="text-shop-muted text-sm">{{ t("profile.orders.dialog.notFound.body") }}</p>
        <button type="button" data-slot="order-not-found-back" :class="[button, 'bg-shop-inverse text-shop-inverse-ink hover:opacity-90']" @click="emit('close')">{{ t("profile.orders.dialog.notFound.back") }}</button>
      </div>
      <InlineRetry v-else-if="detail.failed.value" :message="t('profile.orders.dialog.loadFailed')" @retry="detail.retry()" />
      <OrderCancellationForm v-else-if="order && step === 'request'" :pending="cancellationRequest.sending.value" :error="requestError" @submit="sendRequest" @back="step = 'detail'" />
      <OrderRefundDetailsForm v-else-if="order && step === 'refund'" :purpose="isReturn ? 'return' : 'refund'" :pending="destination.saving.value" :error="refundError" :changing="isReturn ? order.flags.canChangeReturnDestination : order.flags.canChangeRefundDestination" :amount-toman="order.returnDetails?.amountToman ?? order.summary.totalToman" :server-errors="refundFieldErrors" @submit="saveRefundDetails" @back="step = 'detail'" />
      <OrderDetailSections v-else-if="order" :order="order" />
      <p v-if="error && !footer && step === 'detail'" data-slot="order-error" role="alert" class="text-shop-destructive mt-4 text-sm">{{ t(`profile.orders.dialog.errors.${error}`) }}</p>
    </div>

    <template v-if="footer" #footer>
      <div data-slot="order-footer" :data-kind="footer" class="flex flex-col gap-3">
        <p v-if="error" data-slot="order-error" role="alert" class="text-shop-destructive text-sm">{{ t(`profile.orders.dialog.errors.${error}`) }}</p>
        <template v-if="footer === 'actions' && order">
          <template v-if="confirming">
            <p data-slot="order-cancel-question" class="text-shop-ink text-sm">{{ t("profile.orders.dialog.actions.cancelQuestion") }}</p>
            <div class="flex flex-wrap gap-2">
              <ShopButton variant="outline" data-slot="order-cancel-keep" :disabled="orderCancel.cancelling.value" @click="confirming = false">{{ t("profile.orders.dialog.actions.keepOrder") }}</ShopButton>
              <ShopButton data-slot="order-cancel-confirm" class="bg-shop-destructive text-shop-inverse-ink" :loading="orderCancel.cancelling.value" @click="confirmCancel()">{{ t("profile.orders.dialog.actions.cancelOrder") }}</ShopButton>
            </div>
          </template>
          <div v-else class="flex flex-wrap gap-2">
            <ShopButton v-if="order.flags.canContinue" data-slot="order-continue" :loading="payment.starting.value" @click="continuePayment()">{{ t("profile.orders.dialog.actions.continuePayment") }}</ShopButton>
            <ShopButton v-if="order.flags.canCancel" variant="outline" data-slot="order-cancel" @click="confirming = true">{{ t("profile.orders.dialog.actions.cancelOrder") }}</ShopButton>
          </div>
        </template>
        <div v-else-if="footer === 'refund'" class="flex flex-wrap gap-2">
          <ShopButton data-slot="order-refund-details" @click="step = 'refund'">{{ t(isReturn ? (order?.flags.canChangeReturnDestination ? "profile.orders.dialog.actions.changeReturnDetails" : "profile.orders.dialog.actions.addReturnDetails") : order?.flags.canChangeRefundDestination ? "profile.orders.dialog.actions.changeRefundDetails" : "profile.orders.dialog.actions.addRefundDetails") }}</ShopButton>
        </div>
        <div v-else-if="footer === 'request'" class="flex flex-wrap gap-2">
          <ShopButton variant="outline" data-slot="order-request-cancellation" @click="step = 'request'">{{ t("profile.orders.dialog.actions.requestCancellation") }}</ShopButton>
        </div>
        <p v-else-if="footer === 'limit'" data-slot="order-request-limit" class="text-shop-muted text-sm">
          {{ t("profile.orders.dialog.actions.requestLimitNote") }}
          <button v-if="siteInfo.visibility.value.contact" type="button" data-slot="order-contact" class="text-shop-ink focus-visible:ring-shop-ring rounded-sm font-medium underline outline-none focus-visible:ring-2" @click="contactOpen = true">{{ t("profile.orders.dialog.actions.requestLimit") }}</button>
          <template v-else>{{ t("profile.orders.dialog.actions.requestLimit") }}</template>
        </p>
        <p v-else-if="footer === 'help'" data-slot="order-help" class="text-shop-muted text-sm">
          {{ t("profile.orders.dialog.actions.needHelp") }}
          <button v-if="siteInfo.visibility.value.contact" type="button" data-slot="order-contact" class="text-shop-ink focus-visible:ring-shop-ring rounded-sm font-medium underline outline-none focus-visible:ring-2" @click="contactOpen = true">{{ t("profile.orders.dialog.actions.contact") }}</button>
        </p>
        <p v-else-if="footer === 'ended'" data-slot="order-ended" class="text-shop-muted text-sm">{{ t("profile.orders.dialog.actions.ended") }}</p>
      </div>
    </template>
  </ResponsiveDialog>
  <FooterContactDialog v-model:open="contactOpen" :info="siteInfo.info.value" />
</template>
