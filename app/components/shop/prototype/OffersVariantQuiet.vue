<script setup lang="ts">
import { OFFERS, SPECIMENS, promotedPrice } from "./offers-data";

// Variant C — Quiet spread. One title at a time, then a single typographic offer. No banners.
const emit = defineEmits<{ state: [line: string] }>();
const { labels, text, amount, href, digits } = useOfferLocale();
const { reduced, locked, hovering, focused, onFocusOut, toggle } = useMarqueePause();

const titleIndex = ref(0);
const slideIndex = ref(0);
const count = OFFERS.length;
const title = computed(() => OFFERS[titleIndex.value]!);
const slide = computed(() => OFFERS[slideIndex.value]!);
const live = ref("");
let timer: ReturnType<typeof setInterval> | undefined;

const running = computed(() => !reduced.value && !locked.value && !hovering.value && !focused.value);

function stop() {
  if (timer) clearInterval(timer);
  timer = undefined;
}

function sync() {
  stop();
  if (!import.meta.client || !running.value) return;
  timer = setInterval(() => {
    titleIndex.value = (titleIndex.value + 1) % count;
  }, 3200);
}

watch(running, () => sync());
onMounted(sync);
onBeforeUnmount(stop);

function step(direction: number) {
  slideIndex.value = (slideIndex.value + direction + count) % count;
  live.value = text(slide.value.title);
}

const shop = SPECIMENS.shop;
const from = SPECIMENS.from;
const cart = SPECIMENS.cart;
const checkout = SPECIMENS.checkout;
const order = SPECIMENS.order;
const shopPaid = promotedPrice(shop.list, shop.pct);
const fromPaid = promotedPrice(from.list, from.pct);
const cartPaid = promotedPrice(cart.list, cart.pct);
const checkoutPaid = promotedPrice(checkout.list, checkout.pct);
const orderPaid = promotedPrice(order.list, order.pct);

const motion = computed(() => {
  if (reduced.value) return "static";
  if (!running.value) return locked.value ? "paused" : "paused (hover or focus)";
  return "playing";
});

watchEffect(() => {
  emit("state", `marquee ${motion.value} · title ${titleIndex.value + 1} of ${count} · spread ${slideIndex.value + 1} of ${count}`);
});
</script>

<template>
  <section class="mt-6 px-4 md:px-6" data-variant="c" aria-labelledby="offers-prototype-title">
    <p class="text-shop-muted text-xs font-medium">{{ labels.offers }}</p>
    <h2 id="offers-prototype-title" class="sr-only">{{ labels.offers }}</h2>
    <p class="sr-only" aria-live="polite">{{ live }}</p>

    <div
      class="bg-shop-soft mt-2 flex items-center gap-3 rounded-shop-card px-4 py-3"
      @mouseenter="hovering = true"
      @mouseleave="hovering = false"
    >
      <button
        v-if="!reduced"
        type="button"
        class="text-shop-ink focus-visible:ring-shop-ring shrink-0 text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2"
        :aria-pressed="locked"
        @click="toggle"
      >
        {{ locked ? labels.play : labels.pause }}
      </button>
      <ul v-if="reduced" class="flex flex-1 flex-wrap gap-x-4 gap-y-1 text-sm" @focusin="focused = true" @focusout="onFocusOut">
        <li v-for="offer in OFFERS" :key="offer.id">
          <a :href="href(offer.id)" class="focus-visible:ring-shop-ring rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2">{{ text(offer.title) }}</a>
        </li>
      </ul>
      <a
        v-else
        :key="title.id"
        :href="href(title.id)"
        class="offers-flip text-shop-ink focus-visible:ring-shop-ring min-w-0 flex-1 truncate text-sm font-medium outline-none focus-visible:ring-2"
        @focusin="focused = true"
        @focusout="onFocusOut"
      >{{ text(title.title) }}</a>
    </div>

    <div :key="slide.id" class="offers-flip border-shop-line mt-4 grid items-center gap-6 border-t border-b py-8 md:grid-cols-[auto_1fr_auto]">
      <p class="text-shop-ink text-7xl leading-none font-semibold tabular-nums md:text-8xl" dir="ltr">{{ digits(slide.pct) }}<span class="text-3xl">%</span></p>
      <div>
        <p class="text-2xl font-semibold">{{ text(slide.title) }}</p>
        <p v-if="slide.subtitle" class="text-shop-muted mt-1">{{ text(slide.subtitle) }}</p>
        <a :href="href(slide.id)" class="text-shop-ink focus-visible:ring-shop-ring mt-4 inline-flex text-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-2">{{ labels.shopOffer }}</a>
      </div>
      <OfferStandIn v-if="slide.image" :image="true" :tint="slide.tint" class="size-24 rounded-shop-card" />
    </div>
    <div class="mt-3 flex gap-4 text-sm">
      <button type="button" class="focus-visible:ring-shop-ring underline underline-offset-4 outline-none focus-visible:ring-2" @click="step(-1)">{{ labels.prev }}</button>
      <button type="button" class="focus-visible:ring-shop-ring underline underline-offset-4 outline-none focus-visible:ring-2" @click="step(1)">{{ labels.next }}</button>
    </div>

    <PrototypePriceFrame :state="`marquee ${motion} · title ${titleIndex + 1} of ${count} · spread ${slideIndex + 1} of ${count}`">
      <template #shop>
        <article class="border-shop-line flex items-baseline justify-between gap-3 border-b py-3">
          <div>
            <p class="text-sm font-medium">{{ text(shop.name) }}</p>
            <p class="text-shop-muted text-xs">{{ text(shop.brand) }} · {{ labels.ml(digits(shop.sizeMl)) }}</p>
          </div>
          <p class="text-end">
            <span class="font-semibold">{{ labels.money(amount(shopPaid)) }}</span>
            <s class="text-shop-muted ms-2 text-xs">{{ labels.money(amount(shop.list)) }}</s>
            <sup dir="ltr" class="ms-1 text-[11px]">-{{ digits(shop.pct) }}%</sup>
          </p>
        </article>
      </template>
      <template #from>
        <article class="border-shop-line flex items-baseline justify-between gap-3 border-b py-3">
          <div>
            <p class="text-sm font-medium">{{ text(from.name) }}</p>
            <p class="text-shop-muted text-xs">{{ text(from.brand) }} · {{ labels.ml(digits(from.sizeMl)) }}</p>
          </div>
          <p class="text-end">
            <span class="font-semibold">{{ labels.fromPrice(amount(fromPaid)) }}</span>
            <s class="text-shop-muted ms-2 text-xs">{{ labels.money(amount(from.list)) }}</s>
            <sup dir="ltr" class="ms-1 text-[11px]">-{{ digits(from.pct) }}%</sup>
          </p>
        </article>
      </template>
      <template #unavailable>
        <article class="border-shop-line flex items-baseline justify-between gap-3 border-b py-3">
          <p class="text-shop-muted text-sm">{{ text(SPECIMENS.unavailable.name) }}</p>
          <p class="text-shop-destructive text-sm font-medium">{{ labels.unavailable }}</p>
        </article>
      </template>
      <template #cart>
        <p class="border-shop-line flex flex-wrap items-baseline justify-between gap-2 border-b py-3 text-sm">
          <span>{{ text(cart.name) }} <span class="text-shop-muted text-xs">{{ labels.ml(digits(cart.sizeMl)) }} · {{ labels.qty(digits(cart.qty)) }}</span></span>
          <span>
            <span class="font-semibold">{{ labels.money(amount(cartPaid)) }}</span>
            <s class="text-shop-muted ms-2 text-xs">{{ labels.money(amount(cart.list)) }}</s>
            <sup dir="ltr" class="ms-1 text-[11px]">-{{ digits(cart.pct) }}%</sup>
          </span>
        </p>
        <p class="text-shop-muted mt-1 text-xs">{{ labels.subtotal }} {{ labels.money(amount(cartPaid * cart.qty)) }}</p>
      </template>
      <template #checkout>
        <p class="border-shop-line flex flex-wrap items-baseline justify-between gap-2 border-b py-3 text-sm">
          <span>{{ text(checkout.name) }}</span>
          <span>
            <span class="font-semibold">{{ labels.money(amount(checkoutPaid)) }}</span>
            <s class="text-shop-muted ms-2 text-xs">{{ labels.money(amount(checkout.list)) }}</s>
            <sup dir="ltr" class="ms-1 text-[11px]">-{{ digits(checkout.pct) }}%</sup>
          </span>
        </p>
      </template>
      <template #order>
        <p class="border-shop-line flex flex-wrap items-baseline justify-between gap-2 border-b py-3 text-sm">
          <span>{{ text(order.name) }} <span class="text-shop-muted text-xs">{{ labels.ml(digits(order.sizeMl)) }}</span></span>
          <span>
            <span class="font-semibold">{{ labels.money(amount(orderPaid)) }}</span>
            <s class="text-shop-muted ms-2 text-xs">{{ labels.money(amount(order.list)) }}</s>
            <sup dir="ltr" class="ms-1 text-[11px]">-{{ digits(order.pct) }}%</sup>
          </span>
        </p>
      </template>
    </PrototypePriceFrame>
  </section>
</template>

<style scoped>
.offers-flip {
  animation: offers-flip 320ms ease;
}
@keyframes offers-flip {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: none; }
}
@media (prefers-reduced-motion: reduce) {
  .offers-flip { animation: none; }
}
</style>
