<script setup lang="ts">
import { IconX } from "@tabler/icons-vue";
import type { Ref } from "vue";
import { useMediaQuery } from "@vueuse/core";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { CHIP_POP_MS, RING_FLASH_MS, SHAKE_MS, TOTAL_FLASH_MS } from "~~/shared/utils/checkout-motion";
import { GATEWAY_LIMITS } from "~~/shared/utils/checkout-pricing";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { formatToman } from "~~/shared/utils/mega-menu";
import ShopPriceRow from "~/components/shop/ShopPriceRow.vue";
import { useCartStore } from "~/stores/cart";

// The Summary ("Order" in Figma `Checkout / Light`; checkout spec "Checkout page"): the cart's lines
// with the live quote's prices, the discount field, the rows (Merchandise, Discount, Gift wrap,
// Delivery, Total = payable total), the wallet/bank split, and the submit button. Every number is
// the live quote's. Motion (spec "Motion"): a valid code pops a chip in, slides the Discount row in,
// rolls the total and the bank amount and flashes the total row; a rejected code shakes the field.
// Under reduced motion each of those becomes a brief colour ring. A polite live region announces the
// outcome.
const { t, locale } = useI18n();
const ctx = useCheckoutContext();
const cart = useCartStore();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const amount = (toman: number) => formatToman(toman, lang.value);
const price = (toman: number) => t("cart.dropdown.price", { price: amount(toman) });
const digits = (n: number) => toLocaleDigits(String(n), lang.value);
const quote = ctx.quote;
const limits = computed(() => quote.value?.gatewayLimits ?? ctx.quoteApi.failureLimits.value ?? GATEWAY_LIMITS);
const notice = computed(() => {
  const value = ctx.notice.value;
  if (!value) return null;
  if (value.kind === "walletCovers") return t("checkout.notice.walletCovers");
  return t(`checkout.notice.${value.kind}`, { price: amount(value.kind === "walletChanged" ? value.gatewayToman : value.totalToman) });
});
const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");

const lines = computed(() =>
  cart.lines.map((line) => {
    const priced = quote.value?.lines.find((candidate) => candidate.perfumeId === line.perfumeId && candidate.sizeMl === line.sizeMl);
    const name = line.name[lang.value] || line.name.fa || line.name.en;
    const subtotal = priced?.lineSubtotalToman ?? line.unitPriceToman * line.quantity;
    return {
      line,
      name,
      subtotal,
      // The list price of the line, and the Promotion's percentage when one applies to it.
      listSubtotal: priced ? priced.listUnitPriceToman * priced.quantity : subtotal,
      percentage: priced?.promotion?.percentage ?? null,
    };
  }),
);
// "You saved": what Promotions and the discount code took off, shown only when above zero.
const saved = computed(() => (quote.value ? quote.value.promotionSavingsToman + (quote.value.discount?.amountToman ?? 0) : 0));
const changed = computed(() =>
  (quote.value?.lines ?? [])
    .filter((line) => line.priceChanged && line.previousPriceToman !== null)
    .map((line) => {
      const cartLine = cart.lines.find((candidate) => candidate.perfumeId === line.perfumeId && candidate.sizeMl === line.sizeMl);
      return { key: `${line.perfumeId}:${line.sizeMl}`, name: cartLine ? cartLine.name[lang.value] || cartLine.name.fa : "", ml: line.sizeMl, from: line.previousPriceToman!, to: line.unitPriceToman };
    }),
);

// Motion triggers: one timed flag per effect, so each plays once per event.
function pulse(flag: Ref<boolean>, ms: number) {
  flag.value = true;
  setTimeout(() => (flag.value = false), ms);
}
const shaking = ref(false);
const flashing = ref(false);
const ringChip = ref(false);
const ringTotal = ref(false);
const ringField = ref(false);
watch(ctx.popKey, () => {
  if (reduced.value) {
    pulse(ringChip, RING_FLASH_MS);
    pulse(ringTotal, RING_FLASH_MS);
  } else pulse(flashing, TOTAL_FLASH_MS);
});
watch(ctx.shakeKey, () => (reduced.value ? pulse(ringField, RING_FLASH_MS) : pulse(shaking, SHAKE_MS)));

const fieldClass =
  "border-shop-line bg-shop-surface text-shop-ink placeholder:text-shop-muted focus-visible:border-shop-ring focus-visible:ring-shop-ring/30 aria-invalid:border-shop-destructive aria-invalid:ring-shop-destructive/20 dark:bg-shop-surface rounded-shop-card h-12 flex-1 px-4 shadow-none transition-colors duration-300 focus-visible:ring-2";
const onKeydown = (event: KeyboardEvent) => {
  if (event.key === "Enter") {
    event.preventDefault();
    ctx.applyCode();
  }
};
</script>

<template>
  <section
    data-slot="checkout-summary"
    aria-labelledby="checkout-summary-title"
    :aria-busy="ctx.quoteApi.stale.value ? 'true' : undefined"
    class="bg-shop-surface border-shop-line rounded-shop-panel shadow-shop-md flex flex-col gap-5 border p-6"
    :style="{ '--chip-pop-ms': `${CHIP_POP_MS}ms`, '--flash-ms': `${TOTAL_FLASH_MS}ms`, '--shake-ms': `${SHAKE_MS}ms` }"
  >
    <h2 id="checkout-summary-title" class="text-shop-ink text-lg font-semibold">{{ t("checkout.summary.title") }}</h2>
    <p data-slot="checkout-live" role="status" aria-live="polite" class="sr-only">{{ ctx.announcement.value }}</p>

    <!-- After a refused press: the fresh numbers are already on screen; this says why, and nothing is resent. -->
    <p v-if="notice" data-slot="checkout-notice" :data-kind="ctx.notice.value?.kind" role="status" class="bg-shop-soft rounded-shop-card text-shop-ink p-4 text-sm">{{ notice }}</p>
    <p v-if="ctx.submitError.value" data-slot="checkout-submit-error" role="alert" class="text-shop-destructive text-sm">{{ t(`checkout.errors.${ctx.submitError.value}`) }}</p>

    <div v-if="changed.length" data-slot="checkout-price-changed" role="status" class="bg-shop-soft rounded-shop-card flex flex-col gap-1 p-4 text-sm">
      <p class="text-shop-ink font-medium">{{ t("checkout.summary.pricesChanged") }}</p>
      <ul class="text-shop-muted flex flex-col gap-0.5 text-xs">
        <li v-for="row in changed" :key="row.key" data-slot="checkout-price-changed-row">{{ t("checkout.summary.priceChangedRow", { name: row.name, ml: digits(row.ml), from: amount(row.from), to: amount(row.to) }) }}</li>
      </ul>
    </div>

    <ul data-slot="checkout-lines" class="flex flex-col gap-4">
      <li v-for="row in lines" :key="`${row.line.perfumeId}:${row.line.sizeMl}`" data-slot="checkout-line" class="flex items-center gap-3">
        <NuxtImg :src="row.line.image.url" :alt="row.line.image.alt[lang] || row.name" width="56" height="56" loading="lazy" class="bg-shop-soft size-14 shrink-0 rounded-xl object-cover" />
        <div class="flex min-w-0 flex-1 flex-col">
          <span class="text-shop-ink truncate text-sm font-medium">{{ row.name }}</span>
          <span class="text-shop-muted text-xs">{{ t("checkout.summary.lineMeta", { ml: digits(row.line.sizeMl), count: digits(row.line.quantity) }) }}</span>
          <span v-if="row.percentage !== null" data-slot="checkout-line-promotion" class="text-shop-muted text-xs">{{ t("checkout.summary.promotionApplied") }}</span>
        </div>
        <span data-slot="checkout-line-subtotal" class="text-shop-ink shrink-0 text-end text-sm">
          <ShopPriceRow :unit-toman="row.subtotal" :list-toman="row.listSubtotal" :percentage="row.percentage" with-currency />
        </span>
      </li>
    </ul>

    <!-- Discount code: a field with Apply; a valid code becomes a chip with Remove. -->
    <div data-slot="checkout-discount" class="flex flex-col gap-2">
      <template v-if="ctx.appliedDiscount.value">
        <span class="text-shop-muted text-[13px] leading-none">{{ t("checkout.discount.label") }}</span>
        <div class="flex items-center gap-3">
          <span
            :key="ctx.popKey.value"
            data-slot="checkout-discount-chip"
            :data-popped="ctx.popKey.value > 0 && !reduced ? 'true' : undefined"
            class="bg-shop-soft text-shop-ink rounded-shop-pill inline-flex items-center gap-1 ps-3 pe-1 text-sm font-medium transition-shadow"
            :class="ringChip && 'ring-shop-success ring-2'"
          >
            <span dir="ltr" class="[unicode-bidi:isolate]">{{ ctx.appliedDiscount.value.code }}</span>
            <button type="button" data-slot="checkout-discount-remove" :aria-label="t('checkout.discount.remove', { code: ctx.appliedDiscount.value.code })" class="hover:bg-shop-line focus-visible:ring-shop-ring grid size-7 cursor-pointer place-items-center rounded-full outline-none focus-visible:ring-2" @click="ctx.removeCode()">
              <IconX aria-hidden="true" :size="14" />
            </button>
          </span>
          <span data-slot="checkout-discount-percent" class="text-shop-muted text-sm">{{ t("checkout.discount.percentOff", { percent: digits(ctx.appliedDiscount.value.percentage) }) }}</span>
        </div>
        <p data-slot="checkout-discount-applied" class="text-shop-muted text-xs">
          {{ t("checkout.discount.appliedTo", { applied: digits(ctx.appliedDiscount.value.appliedLineCount), total: digits(ctx.appliedDiscount.value.lineCount) }) }}
          · {{ t("checkout.discount.qualifying", { price: price(ctx.appliedDiscount.value.qualifyingSubtotalToman) }) }}
        </p>
      </template>
      <template v-else>
        <Label for="checkout-discount-input" class="text-shop-muted text-[13px] leading-none font-normal">{{ t("checkout.discount.label") }}</Label>
        <div class="flex items-center gap-2" :data-shaking="shaking || undefined" data-slot="checkout-discount-field">
          <Input
            id="checkout-discount-input"
            :model-value="ctx.codeInput.value"
            :placeholder="t('checkout.discount.placeholder')"
            dir="ltr"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            maxlength="64"
            :aria-invalid="ctx.codeError.value ? 'true' : undefined"
            :aria-describedby="ctx.codeError.value ? 'checkout-discount-error' : undefined"
            :class="[fieldClass, ringField && 'ring-shop-destructive ring-2']"
            @update:model-value="ctx.onCodeInput(String($event))"
            @keydown="onKeydown"
          />
          <ShopButton data-slot="checkout-discount-apply" :loading="ctx.applying.value" :disabled="!ctx.codeInput.value.trim()" @click="ctx.applyCode()">{{ t("checkout.discount.apply") }}</ShopButton>
        </div>
        <p v-if="ctx.codeError.value" id="checkout-discount-error" data-slot="checkout-discount-error" class="text-shop-destructive text-[13px] leading-snug" :data-slide="reduced ? undefined : 'true'">{{ ctx.codeError.value.message }}</p>
      </template>
      <!-- Only here, and only while a line is promoted: those lines never take a code. -->
      <p v-if="ctx.anyPromoted.value" data-slot="checkout-discount-hint" class="text-shop-muted text-xs">{{ t("checkout.discount.promotionHint") }}</p>
    </div>

    <!-- The rows. -->
    <div v-if="quote" data-slot="checkout-rows" class="flex flex-col gap-3 text-sm" :class="ctx.quoteApi.stale.value && 'opacity-70'">
      <div class="flex items-center justify-between">
        <span class="text-shop-muted">{{ t("checkout.summary.merchandise") }}</span>
        <span data-slot="checkout-merchandise" class="text-shop-ink">{{ amount(quote.listSubtotalToman) }}</span>
      </div>
      <div v-if="quote.promotionSavingsToman > 0" data-slot="checkout-promotions-row" class="flex items-center justify-between">
        <span class="text-shop-muted">{{ t("checkout.summary.promotions") }}</span>
        <span data-slot="checkout-promotions" class="text-shop-ink">−{{ amount(quote.promotionSavingsToman) }}</span>
      </div>
      <Transition name="checkout-row">
        <div v-if="quote.discount" data-slot="checkout-discount-row" class="flex items-center justify-between">
          <span class="text-shop-muted">{{ t("checkout.summary.discount") }}</span>
          <span class="text-shop-ink">−{{ amount(quote.discount.amountToman) }}</span>
        </div>
      </Transition>
      <div v-if="quote.giftWrap.selected" data-slot="checkout-giftwrap-row" class="flex items-center justify-between">
        <span class="text-shop-muted">{{ t("checkout.summary.giftWrap") }}</span>
        <span class="text-shop-ink">{{ amount(quote.giftWrap.feeToman ?? 0) }}</span>
      </div>
      <div class="flex items-center justify-between">
        <span class="text-shop-muted">{{ t("checkout.summary.delivery") }}</span>
        <span data-slot="checkout-delivery-row" class="text-shop-ink">{{ quote.delivery.free ? t("checkout.delivery.free") : amount(quote.delivery.chargeToman) }}</span>
      </div>
      <div
        :key="ctx.flashKey.value"
        data-slot="checkout-total-row"
        :data-flash="flashing || undefined"
        class="rounded-shop-card -mx-2 flex items-center justify-between px-2 py-1 text-base font-semibold transition-shadow"
        :class="ringTotal && 'ring-shop-success ring-2'"
      >
        <span class="text-shop-ink">{{ t("checkout.summary.total") }}</span>
        <AnimatedAmount data-slot="checkout-total" class="text-shop-ink" :value="quote.payableTotalToman" :format="amount" />
      </div>
      <p v-if="saved > 0" data-slot="checkout-saved" class="text-shop-muted -mt-1 text-end text-xs">{{ t("checkout.summary.saved", { price: price(saved) }) }}</p>

      <div data-slot="checkout-payment" class="border-shop-line flex flex-col gap-2 border-t pt-3">
        <div v-if="quote.walletContributionToman > 0" class="flex items-center justify-between">
          <span class="text-shop-muted">{{ t("checkout.summary.fromWallet") }}</span>
          <span data-slot="checkout-wallet" class="text-shop-ink">−{{ amount(quote.walletContributionToman) }}</span>
        </div>
        <div v-if="quote.gatewayAmountToman > 0" class="flex items-center justify-between">
          <span class="text-shop-muted">{{ t("checkout.summary.atBank") }}</span>
          <AnimatedAmount data-slot="checkout-bank" class="text-shop-ink" :value="quote.gatewayAmountToman" :format="amount" />
        </div>
        <p v-else data-slot="checkout-paid-in-full" class="text-shop-ink font-medium">{{ t("checkout.summary.paidInFull") }}</p>
        <p v-if="quote.walletContributionToman > 0" class="text-shop-muted text-xs">{{ t("checkout.summary.walletFirst") }}</p>
        <p v-if="quote.gatewayAmountToman > 0" data-slot="checkout-gateway-limits" class="text-shop-muted text-xs">
          {{ t("checkout.summary.bankLimit", { min: amount(limits.minToman), max: amount(limits.maxToman) }) }}
        </p>
      </div>
    </div>

    <!-- No quote: still loading, or the server refused one. -->
    <div v-else-if="ctx.quoteApi.loading.value" data-slot="checkout-summary-loading" aria-hidden="true" class="flex flex-col gap-3">
      <Skeleton v-for="n in 4" :key="n" class="h-5 w-full" />
    </div>
    <p v-else-if="ctx.quoteApi.failure.value === 'tooLarge'" role="alert" data-slot="checkout-too-large" class="text-shop-destructive text-sm">
      {{ t("checkout.errors.tooLarge", { max: amount(limits.maxToman) }) }}
    </p>
    <p v-else-if="ctx.quoteApi.failure.value === 'tooSmall'" role="alert" data-slot="checkout-too-small" class="text-shop-destructive text-sm">
      {{ t("checkout.errors.tooSmall", { min: amount(limits.minToman) }) }}
    </p>

    <div class="max-lg:hidden"><CheckoutSubmit /></div>
  </section>
</template>

<style>
@keyframes checkout-chip-pop {
  0% { scale: 0.6; opacity: 0; }
  60% { scale: 1.08; opacity: 1; }
  100% { scale: 1; opacity: 1; }
}
@keyframes checkout-shake {
  0%, 100% { translate: 0; }
  15% { translate: -6px; }
  30% { translate: 6px; }
  45% { translate: -6px; }
  60% { translate: 6px; }
  80% { translate: -3px; }
}
@keyframes checkout-flash {
  0% { background-color: color-mix(in srgb, var(--shop-success) 22%, transparent); }
  100% { background-color: transparent; }
}
@keyframes checkout-reason-in {
  from { opacity: 0; translate: 0 -4px; }
  to { opacity: 1; translate: 0; }
}
[data-slot="checkout-discount-chip"][data-popped] { animation: checkout-chip-pop var(--chip-pop-ms, 380ms) cubic-bezier(0.34, 1.56, 0.64, 1) backwards; }
[data-slot="checkout-discount-field"][data-shaking] { animation: checkout-shake var(--shake-ms, 420ms) ease-in-out; }
[data-slot="checkout-total-row"][data-flash] { animation: checkout-flash var(--flash-ms, 900ms) ease-out; }
[data-slot="checkout-discount-error"][data-slide] { animation: checkout-reason-in 300ms ease-out backwards; }
.checkout-row-enter-active { transition: opacity 300ms ease-out, translate 300ms ease-out; }
.checkout-row-enter-from { opacity: 0; translate: 0 -8px; }
@media (prefers-reduced-motion: reduce) {
  .checkout-row-enter-active { transition: none; }
}
</style>
