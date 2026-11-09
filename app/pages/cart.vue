<script setup lang="ts">
import { IconShoppingBag } from "@tabler/icons-vue";
import EmptyState from "~/components/design-system/EmptyState.vue";
import { Skeleton } from "@/components/ui/skeleton";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { formatToman } from "~~/shared/utils/mega-menu";
import { useCartStore } from "~/stores/cart";

// The cart page (checkout spec "Cart page"; cart spec). The server renders only the frame; the lines
// are browser-local and render after hydration. Checkout stays blocked while a line is not purchasable
// or ordering is closed, and a guest meets the sign-in dialog with the `checkout` intent. Nothing here
// rewrites the stored last-seen prices or the cart itself.
const { t, locale } = useI18n();
const cart = useCartStore();
const routes = useShopRoutes();
const checkout = useCartCheckout();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const money = (toman: number) => t("cart.dropdown.price", { price: formatToman(toman, lang.value) });
useHead({ title: () => t("cart.title"), meta: [{ name: "robots", content: "noindex" }] });
// Until the page itself has hydrated this is a skeleton, never an empty cart: the store may already be
// filled when the page hydrates (the app-level hook can fire first), and the server HTML never has lines.
const ready = ref(false);
onMounted(() => {
  if (!cart.hydrated) cart.hydrate();
  ready.value = true;
});
const barReasonId = useId();
const empty = computed(() => ready.value && cart.lines.length === 0);
</script>

<template>
  <div data-page="cart" class="px-shop-page mx-auto max-w-[calc(1312px+2*var(--spacing-shop-page))] pt-4 pb-10 lg:pt-0">
    <h1 class="text-shop-ink mb-6 text-2xl font-semibold">{{ t("cart.title") }}</h1>

    <div v-if="!ready" data-slot="cart-page-loading" aria-busy="true" class="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <p class="sr-only" role="status">{{ t("cart.page.loading") }}</p>
      <Skeleton class="rounded-shop-panel h-72 w-full" />
      <Skeleton class="rounded-shop-panel h-56 w-full max-lg:hidden" />
    </div>

    <div v-else-if="empty" data-slot="cart-page-empty">
    <EmptyState :title="t('cart.emptyTitle')" :description="t('cart.emptyBody')">
      <template #icon><IconShoppingBag :size="40" /></template>
      <template #actions>
        <NuxtLink
          :to="routes.shop()"
          data-slot="cart-browse"
          class="rounded-shop-pill bg-shop-surface text-shop-ink border-shop-line hover:bg-shop-soft focus-visible:ring-shop-ring ring-offset-shop-bg inline-flex h-10.25 items-center justify-center border px-5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
        >
          {{ t("cart.page.browse") }}
        </NuxtLink>
      </template>
    </EmptyState>
    </div>

    <div v-else class="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <section data-slot="cart-card" aria-labelledby="cart-card-title" class="bg-shop-surface border-shop-line rounded-shop-panel flex flex-col gap-4 border p-6">
        <div class="flex items-baseline justify-between gap-3">
          <h2 id="cart-card-title" class="text-shop-ink text-lg font-semibold">{{ t("cart.page.cartTitle") }}</h2>
          <p data-slot="cart-count" class="text-shop-muted text-sm">{{ t("cart.dropdown.count", { count: toLocaleDigits(String(cart.totalBottles), lang) }, cart.totalBottles) }}</p>
        </div>
        <p v-if="checkout.check.failed.value" data-slot="cart-check-failed" class="text-shop-muted text-xs">
          {{ t("cart.dropdown.checkFailed") }}
          <button type="button" class="text-shop-ink focus-visible:ring-shop-ring rounded-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-2" @click="checkout.check.retry()">{{ t("cart.dropdown.retry") }}</button>
        </p>
        <ul data-slot="cart-lines" class="flex flex-col gap-5">
          <CartLineRow v-for="row in checkout.rows.value" :key="`${row.line.perfumeId}:${row.line.sizeMl}`" :row="row" show-line-subtotal />
        </ul>
      </section>

      <div class="lg:sticky lg:top-30">
        <CartSummaryCard :subtotal="checkout.subtotal.value" :hint="checkout.hint.value" :disabled="checkout.disabled.value" :reason="checkout.reason.value" @checkout="checkout.proceed()" />
      </div>

      <!-- Below lg: the subtotal and Checkout stay in reach above the tab bar. -->
      <div
        data-slot="cart-sticky-bar"
        class="bg-shop-popover border-shop-line rounded-shop-panel shadow-shop-md fixed inset-x-4 bottom-[calc(max(1rem,env(safe-area-inset-bottom))+4.1875rem+0.5rem)] z-30 mx-auto flex max-w-89.5 flex-col gap-2 border p-3 lg:hidden"
      >
        <div class="flex items-center justify-between gap-3">
          <div class="flex min-w-0 flex-col">
            <span class="text-shop-muted text-xs">{{ t("cart.dropdown.subtotal") }}</span>
            <span data-slot="cart-bar-subtotal" class="text-shop-ink text-sm font-semibold">{{ money(checkout.subtotal.value) }}</span>
          </div>
          <CartCheckoutAction :disabled="checkout.disabled.value" :reason="null" :describedby="checkout.reason.value ? barReasonId : undefined" @checkout="checkout.proceed()" />
        </div>
        <p v-if="checkout.reason.value" :id="barReasonId" data-slot="cart-checkout-reason" class="text-shop-muted text-xs">{{ t(`cart.page.blocked.${checkout.reason.value}`) }}</p>
      </div>
    </div>
  </div>
</template>
