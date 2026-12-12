<script setup lang="ts">
import { IconAlertTriangle, IconClock, IconCircleX } from "@tabler/icons-vue";
import { useMediaQuery } from "@vueuse/core";
import type { PaymentOutcomeResponse } from "~~/shared/schemas/payment-outcome";
import { formatTime } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { formatToman } from "~~/shared/utils/mega-menu";

// The centred status card of the result page (checkout spec "Callback, settlement and the result page";
// no Figma frame, so it follows the checkout cards): the status icon, an "Order {number}" tag, the
// outcome's title and body, its actions, and the order's items and total folded into "Items · {total}".
// "Pop + draw" for a paid order: the green circle springs in and the tick draws itself; every other
// outcome only pops its icon. Under reduced motion the icon simply appears (the tick already drawn) and a
// polite live region says "Order placed".
const props = defineProps<{
  outcome: PaymentOutcomeResponse & { orderId: string };
  refreshing?: boolean;
  continuing?: boolean;
  continueError?: "startFailed" | "unavailable" | "failed" | "notPayable" | null;
  cancelling?: boolean;
  cancelError?: "inProgress" | "notCancellable" | "failed" | null;
  /** The shopper just cancelled this order: the polite live region says so. */
  cancelled?: boolean;
}>();
const emit = defineEmits<{ refresh: []; continue: []; cancel: [] }>();
const { t, locale } = useI18n();
const routes = useShopRoutes();
const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const amount = (toman: number) => formatToman(toman, lang.value);
const digits = (n: number) => toLocaleDigits(String(n), lang.value);

const paid = computed(() => props.outcome.outcome === "paid");
/** Which copy the card shows; a payment that never started has its own. */
const kind = computed<"paid" | "pending" | "notStarted" | "notCompleted" | "underReview" | "replaced" | "ended">(() => {
  const { outcome, startFailed } = props.outcome;
  if (outcome === "not_completed") return startFailed ? "notStarted" : "notCompleted";
  if (outcome === "under_review") return "underReview";
  return outcome;
});
const deadline = computed(() => (props.outcome.deadlineAt ? formatTime(props.outcome.deadlineAt, lang.value) : null));
const body = computed(() => {
  if (paid.value) {
    const bank = props.outcome.payableTotalToman - props.outcome.walletToman;
    return bank > 0 ? t("checkout.result.paidMixed", { wallet: amount(props.outcome.walletToman), bank: amount(bank) }) : t("checkout.result.paidInFull");
  }
  if (kind.value === "pending") {
    if (deadline.value && !props.outcome.canContinue) return t("checkout.result.pending.singleLink", { time: deadline.value });
    if (deadline.value) return t("checkout.result.pending.bodyWithDeadline", { time: deadline.value });
    return t("checkout.result.pending.body");
  }
  if (kind.value === "notStarted") return props.outcome.canContinue && deadline.value ? t("checkout.result.notStarted.body", { time: deadline.value }) : t("checkout.result.notStarted.bodyOver");
  if (kind.value === "notCompleted") {
    if (props.outcome.canContinue && deadline.value) return t("checkout.result.notCompleted.body", { time: deadline.value });
    if (props.outcome.canCancel && deadline.value) return t("checkout.result.notCompleted.noRetry", { time: deadline.value });
    return t("checkout.result.notCompleted.over");
  }
  return t(`checkout.result.${kind.value}.body`);
});
const title = computed(() => (paid.value ? t("checkout.result.title") : t(`checkout.result.${kind.value}.title`)));
const failure = computed(() => (props.continueError ? t(`checkout.result.continueErrors.${props.continueError}`) : null));
const cancelFailure = computed(() => (props.cancelError ? t(`checkout.result.cancelErrors.${props.cancelError}`) : null));
const cancelOpen = ref(false);
const canCancel = computed(() => props.outcome.canCancel && (kind.value === "pending" || kind.value === "notStarted" || kind.value === "notCompleted"));
const announcement = computed(() => (paid.value ? t("checkout.result.announce") : props.cancelled ? t("checkout.result.cancelledAnnounce") : ""));
const canTry = computed(() => props.outcome.canContinue && (kind.value === "notStarted" || kind.value === "notCompleted"));
const itemName = (item: PaymentOutcomeResponse["items"][number]) => (lang.value === "en" ? item.perfumeNameEn : item.perfumeNameFa) || item.perfumeNameFa;

const linkBase = "rounded-shop-pill focus-visible:ring-shop-ring ring-offset-shop-bg inline-flex h-10.25 items-center justify-center px-5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-offset-2";
const primaryLink = `${linkBase} bg-shop-inverse text-shop-inverse-ink hover:opacity-90`;
const outlineLink = `${linkBase} bg-shop-surface text-shop-ink border-shop-line hover:bg-shop-soft border`;
</script>

<template>
  <section
    data-slot="checkout-result"
    :data-outcome="outcome.outcome"
    aria-labelledby="checkout-result-title"
    class="bg-shop-surface border-shop-line rounded-shop-panel shadow-shop-md mx-auto flex w-full max-w-md flex-col items-center gap-4 border p-8 text-center"
  >
    <span
      data-slot="result-icon"
      :data-animate="!reduced || undefined"
      aria-hidden="true"
      class="grid size-18 place-items-center rounded-full"
      :class="paid ? 'bg-shop-success text-white' : 'bg-shop-soft text-shop-ink'"
    >
      <svg v-if="paid" viewBox="0 0 24 24" class="size-9" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
        <path data-slot="result-tick" :data-draw="!reduced || undefined" d="M5 12.5l4.5 4.5L19 7.5" pathLength="1" />
      </svg>
      <IconClock v-else-if="kind === 'pending' || kind === 'underReview'" :size="36" />
      <IconAlertTriangle v-else-if="kind === 'notStarted' || kind === 'notCompleted'" :size="36" />
      <IconCircleX v-else :size="36" />
    </span>
    <p data-slot="result-live" role="status" aria-live="polite" class="sr-only">{{ announcement }}</p>
    <span data-slot="result-tag" class="bg-shop-soft text-shop-ink rounded-shop-pill px-3 py-1 text-xs font-medium">{{ t("checkout.result.tag", { number: digits(outcome.orderNumber) }) }}</span>
    <h1 id="checkout-result-title" class="text-shop-ink text-2xl font-semibold">{{ title }}</h1>
    <p data-slot="result-body" class="text-shop-muted text-sm">{{ body }}</p>
    <p v-if="failure" data-slot="result-continue-error" role="alert" class="text-shop-destructive text-sm">{{ failure }}</p>
    <p v-if="cancelFailure" data-slot="result-cancel-error" role="alert" class="text-shop-destructive text-sm">{{ cancelFailure }}</p>

    <div data-slot="result-actions" class="mt-2 flex flex-wrap items-center justify-center gap-2">
      <template v-if="paid">
        <NuxtLink :to="routes.order(outcome.orderId)" data-slot="result-view-order" :class="primaryLink">{{ t("checkout.result.viewOrder") }}</NuxtLink>
        <NuxtLink :to="routes.shop()" data-slot="result-continue" :class="outlineLink">{{ t("checkout.result.continueShopping") }}</NuxtLink>
      </template>
      <template v-else-if="kind === 'pending'">
        <ShopButton data-slot="result-refresh" :loading="refreshing" @click="emit('refresh')">{{ t("checkout.result.refresh") }}</ShopButton>
        <ShopButton v-if="canCancel" variant="outline" data-slot="result-cancel" :loading="cancelling" @click="cancelOpen = true">{{ t("checkout.result.cancelOrder") }}</ShopButton>
        <NuxtLink :to="routes.order(outcome.orderId)" data-slot="result-view-order" :class="outlineLink">{{ t("checkout.result.viewOrder") }}</NuxtLink>
      </template>
      <template v-else-if="kind === 'notStarted' || kind === 'notCompleted'">
        <ShopButton v-if="canTry" data-slot="result-pay-again" :loading="continuing" @click="emit('continue')">{{ kind === "notStarted" ? t("checkout.result.tryAgain") : t("checkout.result.continuePayment") }}</ShopButton>
        <ShopButton v-if="canCancel" variant="outline" data-slot="result-cancel" :loading="cancelling" @click="cancelOpen = true">{{ t("checkout.result.cancelOrder") }}</ShopButton>
        <NuxtLink :to="routes.order(outcome.orderId)" data-slot="result-view-order" :class="canTry || canCancel ? outlineLink : primaryLink">{{ t("checkout.result.viewOrder") }}</NuxtLink>
      </template>
      <template v-else-if="kind === 'underReview'">
        <NuxtLink :to="routes.order(outcome.orderId)" data-slot="result-view-order" :class="primaryLink">{{ t("checkout.result.viewOrder") }}</NuxtLink>
      </template>
      <template v-else>
        <NuxtLink :to="routes.shop()" data-slot="result-continue" :class="primaryLink">{{ t("checkout.result.continueShopping") }}</NuxtLink>
        <NuxtLink :to="routes.order(outcome.orderId)" data-slot="result-view-order" :class="outlineLink">{{ t("checkout.result.viewOrder") }}</NuxtLink>
      </template>
    </div>

    <details data-slot="result-items" class="border-shop-line mt-2 w-full border-t pt-4 text-start">
      <summary class="text-shop-ink focus-visible:ring-shop-ring cursor-pointer rounded-sm text-sm font-medium outline-none focus-visible:ring-2">
        {{ t("checkout.result.items", { total: t("cart.dropdown.price", { price: amount(outcome.payableTotalToman) }) }) }}
      </summary>
      <ul class="mt-3 flex flex-col gap-2">
        <li v-for="(item, index) in outcome.items" :key="index" data-slot="result-item" class="text-shop-ink flex items-start justify-between gap-3 text-sm">
          <span>{{ t("checkout.result.itemLine", { name: itemName(item), ml: digits(item.sizeMl), count: digits(item.quantity) }) }}</span>
          <span class="text-shop-muted shrink-0">{{ t("cart.dropdown.price", { price: amount(item.lineSubtotalToman) }) }}</span>
        </li>
      </ul>
    </details>
    <CheckoutCancelDialog v-model:open="cancelOpen" @confirm="emit('cancel')" />
  </section>
</template>

<style>
@keyframes result-pop {
  0% { scale: 0.4; opacity: 0; }
  70% { scale: 1.08; opacity: 1; }
  100% { scale: 1; opacity: 1; }
}
@keyframes result-draw {
  from { stroke-dashoffset: 1; }
  to { stroke-dashoffset: 0; }
}
[data-slot="result-icon"][data-animate] { animation: result-pop 400ms cubic-bezier(0.34, 1.56, 0.64, 1) backwards; }
[data-slot="result-tick"] { stroke-dasharray: 1; stroke-dashoffset: 0; }
[data-slot="result-tick"][data-draw] { animation: result-draw 300ms ease-out 250ms backwards; }
</style>
