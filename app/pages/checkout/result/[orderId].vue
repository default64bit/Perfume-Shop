<script setup lang="ts">
import { Skeleton } from "@/components/ui/skeleton";

// The result page (`/checkout/result/{orderId}`; checkout spec): a private, uncached page that reads the
// order's payment outcome once and shows it on a centred status card. Wallet-only orders land here after
// Place order. There is no polling; a waiting order has Refresh.
const { t } = useI18n();
const route = useRoute();
const routes = useShopRoutes();
const orderId = computed(() => String(route.params.orderId ?? ""));
const result = usePaymentOutcome(orderId);
const payment = usePaymentContinue(orderId);
// Why Continue payment / Try again did not lead to the bank, shown on the card.
const continueError = ref<"startFailed" | "unavailable" | "failed" | "notPayable" | null>(null);
async function continuePayment() {
  continueError.value = null;
  const outcome = await payment.start();
  if (outcome.status === "start_failed") continueError.value = "startFailed";
  else if (outcome.status === "unavailable") continueError.value = "unavailable";
  else if (outcome.status === "failed") continueError.value = "failed";
  else if (outcome.status === "not_payable") {
    // The order moved on (ended, or a payment is being checked): show it as it is now.
    continueError.value = "notPayable";
    await result.refresh();
  }
}
// Cancel order: the server decides (a payment being checked, an order that already moved on) and the card
// shows the answer; whatever the answer, the order is read again so the card shows it as it is now.
const orderCancel = useOrderCancel(orderId);
const cancelError = ref<"inProgress" | "notCancellable" | "failed" | null>(null);
const cancelled = ref(false);
async function cancelOrder() {
  cancelError.value = null;
  const outcome = await orderCancel.cancel();
  if (outcome.status === "cancelled") cancelled.value = true;
  else cancelError.value = outcome.status === "in_progress" ? "inProgress" : outcome.status === "not_cancellable" ? "notCancellable" : "failed";
  if (outcome.status !== "failed") await result.refresh();
}
useHead({ title: () => t("checkout.result.title"), meta: [{ name: "robots", content: "noindex" }] });

const outcome = computed(() => {
  const value = result.outcome.value;
  return value ? { ...value, orderId: orderId.value } : null;
});
</script>

<template>
  <div data-page="checkout-result" class="px-shop-page mx-auto max-w-[calc(1312px+2*var(--spacing-shop-page))] py-10 lg:py-16">
    <template v-if="result.isPending.value">
      <p class="sr-only" role="status">{{ t("checkout.loading") }}</p>
      <Skeleton data-slot="result-loading" class="rounded-shop-panel mx-auto h-96 w-full max-w-md" />
    </template>
    <CheckoutStatusCard
      v-else-if="outcome"
      :outcome="outcome"
      :refreshing="result.refreshing.value"
      :continuing="payment.starting.value"
      :continue-error="continueError"
      :cancelling="orderCancel.cancelling.value"
      :cancel-error="cancelError"
      :cancelled="cancelled"
      @refresh="result.refresh()"
      @continue="continuePayment()"
      @cancel="cancelOrder()"
    />
    <section v-else-if="result.notFound.value" data-slot="result-not-found" class="bg-shop-surface border-shop-line rounded-shop-panel shadow-shop-md mx-auto flex w-full max-w-md flex-col items-center gap-4 border p-8 text-center">
      <h1 class="text-shop-ink text-2xl font-semibold">{{ t("checkout.result.notFound.title") }}</h1>
      <p class="text-shop-muted text-sm">{{ t("checkout.result.notFound.body") }}</p>
      <NuxtLink :to="routes.shop()" class="rounded-shop-pill bg-shop-inverse text-shop-inverse-ink focus-visible:ring-shop-ring ring-offset-shop-bg inline-flex h-10.25 items-center justify-center px-5 text-sm font-medium outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-offset-2">{{ t("checkout.result.continueShopping") }}</NuxtLink>
    </section>
    <InlineRetry v-else :message="t('checkout.result.loadFailed')" class="mx-auto max-w-md" @retry="result.refresh()" />
  </div>
</template>
