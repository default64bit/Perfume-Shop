<script setup lang="ts">
import { IconChevronLeft } from "@tabler/icons-vue";
import { Skeleton } from "@/components/ui/skeleton";
import { formatToman } from "~~/shared/utils/mega-menu";
import { CHECKOUT_CONTEXT, createCheckoutContext } from "~/composables/useCheckoutContext";
import { useCartStore } from "~/stores/cart";

// The checkout page (checkout spec "Checkout page" and "The live quote is the confirmation"): the
// shopper's details, an optional recipient, the delivery address, delivery and gift wrap, and the
// summary with the discount field, all against one live server quote. A guest never gets here (the
// server redirects to sign-in); an empty cart or any line that cannot be bought sends the shopper
// back to the cart. Submitting from this quote is the next slice.
const { t, locale } = useI18n();
const cart = useCartStore();
const routes = useShopRoutes();
const ctx = createCheckoutContext();
provide(CHECKOUT_CONTEXT, ctx);
const { quoteApi } = ctx;
useHead({ title: () => t("checkout.title"), meta: [{ name: "robots", content: "noindex" }] });

// An empty cart, a line the availability check says is gone, or a quote the server refuses for the
// cart's sake all lead back to the cart, which says what to fix.
const { hasUnpurchasable, check } = useCartRows();
const backToCart = computed(() => ctx.ready.value && !ctx.placed.value && (cart.lines.length === 0 || (!check.pending.value && hasUnpurchasable.value) || quoteApi.failure.value === "cart"));
watch(
  backToCart,
  (leave) => {
    if (leave) void navigateTo(routes.cart(), { replace: true });
  },
  { immediate: true },
);
// The chosen address vanished (deleted elsewhere): ask for a new choice.
watch(
  () => quoteApi.failure.value,
  (failure) => {
    if (failure === "address") void ctx.dropAddress();
  },
);

const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
// The bar steps aside while a field has focus, like the tab bar, so the keyboard leaves the field room.
const { open: keyboardOpen } = useSoftKeyboard();
const barTotal = computed(() => (ctx.quote.value ? t("cart.dropdown.price", { price: formatToman(ctx.quote.value.payableTotalToman, lang.value) }) : ""));
</script>

<template>
  <div data-page="checkout" class="px-shop-page mx-auto max-w-[calc(1312px+2*var(--spacing-shop-page))] pt-4 pb-10 lg:pt-0">
    <NuxtLink :to="routes.cart()" data-slot="checkout-back" class="text-shop-muted hover:text-shop-ink focus-visible:ring-shop-ring mb-4 inline-flex items-center gap-1 rounded-sm text-sm outline-none focus-visible:ring-2">
      <IconChevronLeft aria-hidden="true" :size="16" class="rtl:rotate-180" />
      {{ t("checkout.back") }}
    </NuxtLink>
    <h1 class="sr-only">{{ t("checkout.title") }}</h1>

    <div v-if="!ctx.ready.value" data-slot="checkout-loading" aria-busy="true" class="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <p class="sr-only" role="status">{{ t("checkout.loading") }}</p>
      <div class="flex flex-col gap-6">
        <Skeleton class="rounded-shop-panel h-72 w-full" />
        <Skeleton class="rounded-shop-panel h-64 w-full" />
        <Skeleton class="rounded-shop-panel h-48 w-full" />
      </div>
      <Skeleton class="rounded-shop-panel h-96 w-full max-lg:hidden" />
    </div>

    <template v-else-if="!backToCart && !ctx.placed.value">
      <p v-if="quoteApi.failure.value === 'closed'" role="alert" data-slot="checkout-closed" class="bg-shop-soft border-shop-line rounded-shop-card text-shop-ink mb-6 border p-4 text-sm">{{ t("checkout.errors.closed") }}</p>
      <div v-else-if="quoteApi.failure.value === 'server'" role="alert" data-slot="checkout-error" class="bg-shop-surface border-shop-line rounded-shop-card mb-6 flex flex-col items-start gap-3 border p-5">
        <p class="text-shop-ink text-sm">{{ t("checkout.errors.server") }}</p>
        <ShopButton variant="outline" data-slot="checkout-retry" @click="quoteApi.retry()">{{ t("checkout.errors.retry") }}</ShopButton>
      </div>

      <div class="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div class="flex flex-col gap-6">
          <CheckoutDetailsCard />
          <CheckoutRecipientCard v-if="ctx.form.sendToOther" />
          <CheckoutAddressCard />
          <CheckoutDeliveryCard />
        </div>
        <div class="lg:sticky lg:top-30">
          <CheckoutSummaryCard />
        </div>
      </div>

      <!-- Below lg: the total and the submit button stay in reach above the tab bar. -->
      <div
        v-show="!keyboardOpen"
        data-slot="checkout-sticky-bar"
        class="bg-shop-popover border-shop-line rounded-shop-panel shadow-shop-md fixed inset-x-4 bottom-[calc(max(1rem,env(safe-area-inset-bottom))+4.1875rem+0.5rem)] z-30 mx-auto flex max-w-89.5 items-center justify-between gap-3 border p-3 lg:hidden"
      >
        <div class="flex min-w-0 flex-col">
          <span class="text-shop-muted text-xs">{{ t("checkout.summary.total") }}</span>
          <span data-slot="checkout-bar-total" class="text-shop-ink text-sm font-semibold">{{ barTotal }}</span>
        </div>
        <CheckoutSubmit class="!w-auto shrink-0" />
      </div>
    </template>
  </div>
</template>
