<script setup lang="ts">
import ShopPriceRow from "~/components/shop/ShopPriceRow.vue";
// The order dialog's contents, in the specified order (profile spec "Order dialog"; Figma `Profile /
// Order` 130:6249): header line (state badge, payment label, Pay by), Items, Your details, Delivery, the
// gift-wrap line, Tracking, Summary, Transactions and Status dates, plus the cancellation request note.
// Everything shown is the server's snapshot or computation; nothing here is derived from the cart.
import { IconCheck, IconCopy } from "@tabler/icons-vue";
import type { OrderDetail, OrderTransaction } from "~~/shared/schemas/profile-orders";
import { formatDate, formatDateTime, formatTime } from "~~/shared/utils/format-date";
import { formatPhoneForDisplay, toLocaleDigits } from "~~/shared/utils/locale-digits";
import { formatToman } from "~~/shared/utils/mega-menu";
import { provinceName } from "~~/shared/utils/provinces";
import { paymentLabelKey } from "~~/shared/utils/profile-orders";

const props = defineProps<{ order: OrderDetail }>();
const { t, locale } = useI18n();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const digits = (n: number | string) => toLocaleDigits(String(n), lang.value);
const money = (toman: number) => formatToman(toman, lang.value);
const amount = (toman: number) => t("profile.orders.card.price", { amount: money(toman) });
/** "You saved": what Promotions and the discount code took off, shown only when above zero. */
const saved = computed(() => props.order.summary.promotionsToman + (props.order.summary.discount?.toman ?? 0));
const nameOf = (line: OrderDetail["items"][number]) => (lang.value === "en" ? line.perfumeNameEn : line.perfumeNameFa) || line.perfumeNameFa;
const phone = (value: string) => formatPhoneForDisplay(value, lang.value);

const recipient = computed(() => [props.order.delivery.recipientGivenName, props.order.delivery.recipientFamilyName].filter(Boolean).join(" "));
const placeLine = computed(() => [provinceName(props.order.delivery.province, lang.value), props.order.delivery.city, digits(props.order.delivery.postalCode)].join(lang.value === "en" ? ", " : "، "));
const purchaserName = computed(() => `${props.order.purchaser.givenName} ${props.order.purchaser.familyName}`.trim());

const heading = "text-shop-ink text-base font-semibold";
const row = "flex items-baseline justify-between gap-4 text-sm";

// The tracking code is copied as typed; the button says so for a moment.
const copied = ref(false);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;
async function copyCode() {
  if (!props.order.tracking) return;
  try {
    await navigator.clipboard.writeText(props.order.tracking.code);
    copied.value = true;
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => (copied.value = false), 2000);
  } catch {
    // Copying is a convenience: the code stays on screen to select.
  }
}
onBeforeUnmount(() => clearTimeout(copiedTimer));

function transactionLine(item: OrderTransaction): { title: string; detail: string | null; amount: string | null } {
  switch (item.kind) {
    case "hold":
      return { title: t("profile.orders.dialog.hold", { amount: money(item.amountToman) }), detail: null, amount: null };
    case "bank_pending":
      return { title: t("profile.orders.dialog.bankPending"), detail: t(`profile.orders.payment.${item.underReview ? "underReview" : "awaitingPayment"}`), amount: amount(item.amountToman) };
    case "wallet_paid":
      return { title: t("profile.orders.dialog.paidWallet"), detail: null, amount: amount(item.amountToman) };
    case "bank_paid":
      return { title: t("profile.orders.dialog.paidBank"), detail: item.reference ? t("profile.orders.dialog.ref", { reference: digits(item.reference) }) : null, amount: amount(item.amountToman) };
    case "refund": {
      if (!item.completedAt) return { title: t("profile.orders.dialog.refundPending"), detail: null, amount: amount(item.amountToman) };
      const where = item.method === "bank_transfer" ? "refundBank" : "refundWallet";
      const parts = [formatDate(item.completedAt, lang.value), item.reference ? t("profile.orders.dialog.ref", { reference: digits(item.reference) }) : null].filter(Boolean);
      return { title: t(`profile.orders.dialog.${where}`), detail: parts.join(" · "), amount: amount(item.amountToman) };
    }
    case "return":
      return { title: t("profile.orders.dialog.returned"), detail: [formatDate(item.at, lang.value), item.reference ? t("profile.orders.dialog.ref", { reference: digits(item.reference) }) : null].filter(Boolean).join(" · "), amount: amount(item.amountToman) };
  }
}
const transactions = computed(() => props.order.transactions.map((item) => ({ item, ...transactionLine(item) })));
const request = computed(() => props.order.cancellationRequest);
</script>

<template>
  <div data-slot="order-detail" :data-state="order.state" class="flex flex-col gap-6">
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
      <OrderStatusBadge :state="order.state" />
      <span data-slot="order-detail-payment" class="text-shop-muted text-sm">{{ t(`profile.orders.payment.${paymentLabelKey(order.paymentLabel)}`) }}</span>
      <span v-if="order.payBy" data-slot="order-detail-pay-by" class="text-shop-muted text-sm">{{ t("profile.orders.card.payBy", { time: formatTime(order.payBy, lang) }) }}</span>
    </div>

    <p v-if="order.returnDetails" data-slot="order-return-note" class="bg-shop-soft text-shop-ink rounded-2xl px-4 py-3 text-sm">
      {{ t("profile.orders.dialog.returnNote", { amount: money(order.returnDetails.amountToman) }) }}
      <template v-if="order.returnDetails.destination">{{ " " }}{{ t(`profile.orders.dialog.refundDetails.${order.returnDetails.destination.kind}`, { date: formatDate(order.returnDetails.destination.addedAt, lang) }) }}</template>
    </p>
    <p v-if="order.refundDetails" data-slot="order-refund-details-note" class="bg-shop-soft text-shop-ink rounded-2xl px-4 py-3 text-sm">
      {{ t(`profile.orders.dialog.refundDetails.${order.refundDetails.kind}`, { date: formatDate(order.refundDetails.addedAt, lang) }) }}
    </p>
    <p v-if="request?.status === 'pending'" data-slot="order-request-note" class="bg-shop-soft text-shop-ink rounded-2xl px-4 py-3 text-sm">
      {{ t("profile.orders.dialog.cancellation.requested", { date: formatDate(request.requestedAt, lang) }) }}
    </p>
    <p v-else-if="request?.status === 'rejected' && request.rejectionReason" data-slot="order-request-note" class="bg-shop-soft text-shop-ink rounded-2xl px-4 py-3 text-sm">
      {{ t("profile.orders.dialog.cancellation.rejected", { reason: request.rejectionReason }) }}
    </p>

    <section data-slot="order-items" class="flex flex-col gap-3" aria-labelledby="order-items-title">
      <h3 id="order-items-title" :class="heading">{{ t("profile.orders.dialog.items") }}</h3>
      <ul class="flex flex-col gap-2">
        <li v-for="(line, index) in order.items" :key="index" data-slot="order-line" class="border-shop-line flex items-center gap-3 rounded-2xl border p-2 pe-4">
          <span class="bg-shop-soft text-shop-muted grid h-16 w-14 shrink-0 place-items-center overflow-hidden rounded-xl text-center text-[10px] leading-tight">
            <NuxtImg v-if="line.imageUrl" :src="line.imageUrl" alt="" :width="56" :height="64" loading="lazy" sizes="56px" class="size-full object-cover" />
            <span v-else data-slot="order-line-placeholder" class="px-1">{{ t("profile.orders.dialog.imageUnavailable") }}</span>
          </span>
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="text-shop-ink text-sm font-medium">{{ nameOf(line) }}</span>
            <span class="text-shop-muted text-xs">{{ t("profile.orders.card.itemMeta", { ml: digits(line.sizeMl), count: digits(line.quantity) }) }}</span>
          </span>
          <span data-slot="order-line-price" class="text-shop-ink shrink-0 text-sm"><ShopPriceRow :unit-toman="line.lineSubtotalToman" :list-toman="line.listSubtotalToman" :percentage="line.promotionPercentage" with-currency /></span>
        </li>
      </ul>
    </section>

    <section data-slot="order-details" class="flex flex-col gap-2" aria-labelledby="order-details-title">
      <h3 id="order-details-title" :class="heading">{{ t("profile.orders.dialog.yourDetails") }}</h3>
      <dl class="text-sm">
        <div :class="row"><dt class="text-shop-muted">{{ t("profile.orders.dialog.name") }}</dt><dd class="text-shop-ink">{{ purchaserName }}</dd></div>
        <div :class="row"><dt class="text-shop-muted">{{ t("profile.orders.dialog.phone") }}</dt><dd class="text-shop-ink" dir="ltr">{{ phone(order.purchaser.phone) }}</dd></div>
        <div v-if="order.purchaser.telephone" :class="row"><dt class="text-shop-muted">{{ t("profile.orders.dialog.telephone") }}</dt><dd class="text-shop-ink" dir="ltr">{{ phone(order.purchaser.telephone) }}</dd></div>
      </dl>
      <p class="text-shop-muted text-xs">{{ t("profile.orders.dialog.phoneNote") }}</p>
    </section>

    <section data-slot="order-delivery" class="flex flex-col gap-1" aria-labelledby="order-delivery-title">
      <h3 id="order-delivery-title" :class="heading">{{ t("profile.orders.dialog.delivery") }}</h3>
      <p v-if="recipient" class="text-shop-ink text-sm">{{ recipient }}</p>
      <p class="text-shop-muted text-sm">{{ placeLine }}</p>
      <p class="text-shop-muted text-sm">{{ order.delivery.addressText }}</p>
      <p class="text-shop-muted text-sm" dir="ltr" :class="lang === 'fa' ? 'text-end' : ''">{{ phone(order.delivery.recipientPhone) }}</p>
      <p v-if="order.delivery.correctedAt" data-slot="order-corrected" class="text-shop-muted text-xs">{{ t("profile.orders.dialog.corrected", { date: formatDate(order.delivery.correctedAt, lang) }) }}</p>
      <p v-if="order.giftWrap" data-slot="order-gift-wrap" class="text-shop-ink mt-1 text-sm">{{ t("profile.orders.dialog.giftWrap") }}</p>
    </section>

    <section v-if="order.tracking" data-slot="order-tracking" class="flex flex-col gap-2" aria-labelledby="order-tracking-title">
      <h3 id="order-tracking-title" :class="heading">{{ t("profile.orders.dialog.tracking") }}</h3>
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-shop-muted text-sm">{{ t("profile.orders.dialog.trackingCode") }}</span>
        <code data-slot="order-tracking-code" dir="ltr" class="bg-shop-soft text-shop-ink rounded-lg px-2 py-1 text-sm">{{ order.tracking.code }}</code>
        <button type="button" data-slot="order-tracking-copy" class="text-shop-ink focus-visible:ring-shop-ring hover:bg-shop-soft inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs outline-none focus-visible:ring-2" @click="copyCode">
          <component :is="copied ? IconCheck : IconCopy" aria-hidden="true" :size="14" />
          {{ copied ? t("profile.orders.dialog.copied") : t("profile.orders.dialog.copy") }}
        </button>
        <span class="sr-only" role="status" aria-live="polite">{{ copied ? t("profile.orders.dialog.copied") : "" }}</span>
      </div>
      <a v-if="order.tracking.url" :href="order.tracking.url" target="_blank" rel="noopener noreferrer" data-slot="order-tracking-link" class="text-shop-ink focus-visible:ring-shop-ring w-fit rounded-sm text-sm underline outline-none focus-visible:ring-2">{{ t("profile.orders.dialog.track") }}</a>
    </section>

    <section data-slot="order-summary" class="border-shop-line flex flex-col gap-2 border-t pt-4" aria-labelledby="order-summary-title">
      <h3 id="order-summary-title" :class="heading">{{ t("profile.orders.dialog.summary") }}</h3>
      <dl>
        <div :class="row"><dt class="text-shop-muted">{{ t("profile.orders.dialog.merchandise") }}</dt><dd data-slot="order-summary-merchandise" class="text-shop-ink">{{ money(order.summary.listToman) }}</dd></div>
        <div v-if="order.summary.promotionsToman > 0" data-slot="order-summary-promotions" :class="row"><dt class="text-shop-muted">{{ t("profile.orders.dialog.promotions") }}</dt><dd class="text-shop-ink">−{{ money(order.summary.promotionsToman) }}</dd></div>
        <div v-if="order.summary.discount" data-slot="order-summary-discount" :class="row"><dt class="text-shop-muted">{{ t("profile.orders.dialog.discount", { code: order.summary.discount.code }) }}</dt><dd class="text-shop-ink">−{{ money(order.summary.discount.toman) }}</dd></div>
        <div v-if="order.summary.giftWrapToman !== null" :class="row"><dt class="text-shop-muted">{{ t("profile.orders.dialog.giftWrapFee") }}</dt><dd class="text-shop-ink">{{ money(order.summary.giftWrapToman) }}</dd></div>
        <div :class="row"><dt class="text-shop-muted">{{ t("profile.orders.dialog.deliveryFee") }}</dt><dd class="text-shop-ink">{{ order.summary.deliveryFree ? t("profile.orders.dialog.free") : money(order.summary.deliveryToman) }}</dd></div>
        <div :class="[row, 'pt-2 text-base font-semibold']"><dt class="text-shop-ink">{{ t("profile.orders.dialog.total") }}</dt><dd data-slot="order-summary-total" class="text-shop-ink">{{ amount(order.summary.totalToman) }}</dd></div>
        <p v-if="saved > 0" data-slot="order-summary-saved" class="text-shop-muted pt-1 text-end text-xs">{{ t("profile.orders.dialog.youSaved", { amount: amount(saved) }) }}</p>
      </dl>
    </section>

    <section v-if="transactions.length" data-slot="order-transactions" class="border-shop-line flex flex-col gap-3 border-t pt-4" aria-labelledby="order-transactions-title">
      <h3 id="order-transactions-title" :class="heading">{{ t("profile.orders.dialog.transactions") }}</h3>
      <ul class="flex flex-col gap-2">
        <li
          v-for="(entry, index) in transactions"
          :key="index"
          data-slot="order-transaction"
          :data-kind="entry.item.kind"
          :class="entry.item.kind === 'hold' ? 'bg-shop-soft text-shop-muted rounded-full px-4 py-2.5 text-sm' : 'flex items-baseline justify-between gap-4 text-sm'"
        >
          <template v-if="entry.item.kind === 'hold'">{{ entry.title }}</template>
          <template v-else>
            <span class="flex flex-col"><span class="text-shop-ink font-medium">{{ entry.title }}</span><span v-if="entry.detail" class="text-shop-muted text-xs">{{ entry.detail }}</span></span>
            <span class="text-shop-ink shrink-0">{{ entry.amount }}</span>
          </template>
        </li>
      </ul>
    </section>

    <section data-slot="order-dates" class="border-shop-line flex flex-col gap-2 border-t pt-4" aria-labelledby="order-dates-title">
      <h3 id="order-dates-title" :class="heading">{{ t("profile.orders.dialog.dates") }}</h3>
      <dl>
        <div v-for="date in order.dates" :key="date.key" data-slot="order-date" :data-key="date.key" :class="row">
          <dt class="text-shop-muted">{{ t(`profile.orders.dialog.dateKeys.${date.key}`) }}</dt>
          <dd class="text-shop-ink"><time :datetime="date.at">{{ formatDateTime(date.at, lang) }}</time></dd>
        </div>
      </dl>
    </section>
  </div>
</template>
