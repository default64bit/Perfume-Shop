<script setup lang="ts">
import { IconChevronLeft, IconChevronRight, IconPlayerPause, IconPlayerPlay } from "@tabler/icons-vue";
import { OFFERS, SPECIMENS, promotedPrice } from "./offers-data";

// Variant B — Editorial type. Oversized scrolling titles, then a portrait card rail.
const emit = defineEmits<{ state: [line: string] }>();
const { lang, labels, text, amount, href, digits } = useOfferLocale();
const { reduced, locked, hovering, focused, playing, onFocusOut, toggle } = useMarqueePause();

const index = ref(0);
const count = OFFERS.length;
const viewport = ref<HTMLElement | null>(null);
const cardPx = ref(0);
const live = ref("");

function measure() {
  const box = viewport.value;
  if (!box) return;
  const style = getComputedStyle(box);
  const width = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  if (!width) return;
  const wide = window.matchMedia("(min-width: 768px)").matches;
  cardPx.value = Math.round(width * (wide ? 0.46 : 0.82));
}

function step(direction: number) {
  index.value = (index.value + direction + count) % count;
  live.value = text(OFFERS[index.value]!.title);
}

onMounted(() => {
  measure();
  window.addEventListener("resize", measure);
});
onBeforeUnmount(() => window.removeEventListener("resize", measure));

const shift = computed(() => {
  if (!cardPx.value) return undefined;
  const sign = lang.value === "en" ? -1 : 1;
  return { transform: `translate3d(${sign * index.value * (cardPx.value + 12)}px, 0, 0)` };
});

function ink(offer: (typeof OFFERS)[number]) {
  if (offer.image) return "text-white";
  if (offer.tint === "inverse") return "text-shop-inverse-ink";
  return "text-shop-ink";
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
  if (locked.value) return "paused";
  if (hovering.value || focused.value) return "paused (hover or focus)";
  return "playing";
});

watchEffect(() => {
  emit("state", `marquee ${motion.value} · card ${index.value + 1} of ${count}`);
});
</script>

<template>
  <section class="mt-6" data-variant="b" :class="lang === 'en' ? 'is-ltr' : 'is-rtl'" aria-labelledby="offers-prototype-title">
    <h2 id="offers-prototype-title" class="sr-only">{{ labels.offers }}</h2>
    <p class="sr-only" aria-live="polite">{{ live }}</p>

    <div
      class="bg-shop-soft relative overflow-x-hidden"
      @mouseenter="hovering = true"
      @mouseleave="hovering = false"
    >
      <ul v-if="reduced" class="flex flex-wrap gap-x-8 gap-y-2 px-4 py-8 md:px-6" @focusin="focused = true" @focusout="onFocusOut">
        <li v-for="offer in OFFERS" :key="offer.id">
          <a :href="href(offer.id)" class="text-shop-ink focus-visible:ring-shop-ring text-3xl font-semibold underline-offset-4 outline-none hover:underline focus-visible:ring-2 md:text-5xl">{{ text(offer.title) }}</a>
        </li>
      </ul>
      <div v-else class="overflow-hidden py-8" @focusin="focused = true" @focusout="onFocusOut">
        <div class="offers-track flex w-max items-center" :class="playing ? 'is-running' : 'is-paused'">
          <ul v-for="copy in 2" :key="copy" class="flex items-center" :aria-hidden="copy === 2 ? 'true' : undefined">
            <li v-for="offer in OFFERS" :key="`${copy}-${offer.id}`">
              <a
                :href="href(offer.id)"
                :tabindex="copy === 2 ? -1 : undefined"
                class="text-shop-ink focus-visible:ring-shop-ring px-8 text-4xl font-semibold whitespace-nowrap outline-none hover:underline focus-visible:ring-2 md:text-6xl"
              >{{ text(offer.title) }}</a>
            </li>
          </ul>
        </div>
      </div>
      <button
        v-if="!reduced"
        type="button"
        class="bg-shop-surface text-shop-ink focus-visible:ring-shop-ring absolute end-3 top-3 grid size-9 place-items-center rounded-full shadow-shop-sm outline-none focus-visible:ring-2"
        :aria-pressed="locked"
        :aria-label="locked ? labels.play : labels.pause"
        @click="toggle"
      >
        <IconPlayerPlay v-if="locked" aria-hidden="true" class="size-5" />
        <IconPlayerPause v-else aria-hidden="true" class="size-5" />
      </button>
    </div>

    <div class="relative mt-4">
      <div ref="viewport" class="overflow-hidden px-4 md:px-6">
        <div class="flex gap-3 motion-reduce:transition-none" :class="cardPx ? 'transition-transform duration-300' : ''" :style="shift">
          <article v-for="offer in OFFERS" :key="offer.id" data-offer class="w-[82%] shrink-0 md:w-[46%]" :style="cardPx ? { width: `${cardPx}px` } : undefined">
            <a :href="href(offer.id)" class="focus-visible:ring-shop-ring block rounded-shop-panel outline-none focus-visible:ring-2">
              <span class="relative block aspect-3/4 overflow-hidden rounded-shop-panel">
                <OfferStandIn class="absolute inset-0 size-full" :image="offer.image" :tint="offer.tint" />
                <span class="absolute start-4 top-4 text-6xl leading-none font-semibold md:text-8xl" :class="ink(offer)" dir="ltr">{{ digits(offer.pct) }}<span class="text-3xl">%</span></span>
              </span>
              <span class="mt-3 block text-lg font-semibold">{{ text(offer.title) }}</span>
              <span v-if="offer.subtitle" class="text-shop-muted mt-1 block text-sm">{{ text(offer.subtitle) }}</span>
            </a>
          </article>
        </div>
      </div>
      <div class="absolute start-2 top-1/3 z-10">
        <IconButton :label="labels.prev" @click="step(-1)">
          <IconChevronLeft aria-hidden="true" class="size-5 rtl:rotate-180" />
        </IconButton>
      </div>
      <div class="absolute end-2 top-1/3 z-10">
        <IconButton :label="labels.next" @click="step(1)">
          <IconChevronRight aria-hidden="true" class="size-5 rtl:rotate-180" />
        </IconButton>
      </div>
    </div>

    <PrototypePriceFrame :state="`marquee ${motion} · card ${index + 1} of ${count}`">
      <template #shop>
        <article class="max-w-56">
          <div class="relative">
            <OfferStandIn image tint="lavender" class="aspect-3/4 w-full rounded-shop-panel" />
            <span dir="ltr" class="bg-shop-inverse text-shop-inverse-ink absolute start-3 top-3 grid size-12 place-items-center rounded-xl text-sm font-semibold">-{{ digits(shop.pct) }}%</span>
          </div>
          <p class="mt-2 text-sm font-semibold">{{ text(shop.name) }}</p>
          <p class="text-shop-muted text-xs">{{ text(shop.brand) }} · {{ labels.ml(digits(shop.sizeMl)) }}</p>
          <p class="mt-1 text-base font-semibold">{{ labels.money(amount(shopPaid)) }}</p>
          <s class="text-shop-muted text-xs">{{ labels.money(amount(shop.list)) }}</s>
        </article>
      </template>
      <template #from>
        <article class="max-w-56">
          <div class="relative">
            <OfferStandIn image tint="sage" class="aspect-3/4 w-full rounded-shop-panel" />
            <span dir="ltr" class="bg-shop-inverse text-shop-inverse-ink absolute start-3 top-3 grid size-12 place-items-center rounded-xl text-sm font-semibold">-{{ digits(from.pct) }}%</span>
          </div>
          <p class="mt-2 text-sm font-semibold">{{ text(from.name) }}</p>
          <p class="text-shop-muted text-xs">{{ text(from.brand) }} · {{ labels.ml(digits(from.sizeMl)) }}</p>
          <p class="mt-1 text-base font-semibold">{{ labels.fromPrice(amount(fromPaid)) }}</p>
          <s class="text-shop-muted text-xs">{{ labels.money(amount(from.list)) }}</s>
        </article>
      </template>
      <template #unavailable>
        <article class="max-w-56">
          <OfferStandIn image tint="rose" class="aspect-3/4 w-full rounded-shop-panel opacity-50" />
          <p class="text-shop-muted mt-2 text-sm font-semibold">{{ text(SPECIMENS.unavailable.name) }}</p>
          <p class="text-shop-destructive text-sm font-medium">{{ labels.unavailable }}</p>
        </article>
      </template>
      <template #cart>
        <div class="flex items-start gap-3">
          <div class="relative shrink-0">
            <OfferStandIn image tint="rose" class="h-20 w-16 rounded-xl" />
            <span dir="ltr" class="bg-shop-inverse text-shop-inverse-ink absolute -top-1 start-0 rounded-md px-1 text-[10px] font-semibold">-{{ digits(cart.pct) }}%</span>
          </div>
          <div>
            <p class="text-sm font-medium">{{ text(cart.name) }}</p>
            <p class="text-shop-muted text-xs">{{ labels.ml(digits(cart.sizeMl)) }} · {{ labels.qty(digits(cart.qty)) }}</p>
            <p class="mt-1 font-semibold">{{ labels.money(amount(cartPaid)) }}</p>
            <s class="text-shop-muted text-xs">{{ labels.money(amount(cart.list)) }}</s>
            <p class="mt-1 text-sm">{{ labels.subtotal }} {{ labels.money(amount(cartPaid * cart.qty)) }}</p>
          </div>
        </div>
      </template>
      <template #checkout>
        <div class="flex items-center gap-3">
          <span dir="ltr" class="bg-shop-inverse text-shop-inverse-ink grid size-11 shrink-0 place-items-center rounded-xl text-xs font-semibold">-{{ digits(checkout.pct) }}%</span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium">{{ text(checkout.name) }}</p>
            <p class="text-shop-muted text-xs">{{ labels.ml(digits(checkout.sizeMl)) }}</p>
          </div>
          <p class="text-end">
            <span class="block font-semibold">{{ labels.money(amount(checkoutPaid)) }}</span>
            <s class="text-shop-muted text-xs">{{ labels.money(amount(checkout.list)) }}</s>
          </p>
        </div>
      </template>
      <template #order>
        <div class="flex items-center gap-3">
          <span dir="ltr" class="bg-shop-inverse text-shop-inverse-ink grid size-11 shrink-0 place-items-center rounded-xl text-xs font-semibold">-{{ digits(order.pct) }}%</span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium">{{ text(order.name) }}</p>
            <p class="text-shop-muted text-xs">{{ labels.ml(digits(order.sizeMl)) }} · {{ labels.qty(digits(order.qty)) }}</p>
          </div>
          <p class="text-end">
            <span class="block font-semibold">{{ labels.money(amount(orderPaid)) }}</span>
            <s class="text-shop-muted text-xs">{{ labels.money(amount(order.list)) }}</s>
          </p>
        </div>
      </template>
    </PrototypePriceFrame>
  </section>
</template>

<style scoped>
.offers-track.is-running,
.offers-track.is-paused {
  animation: offers-marquee 48s linear infinite;
}
.offers-track.is-paused {
  animation-play-state: paused;
}
@keyframes offers-marquee {
  from { transform: translateX(0); }
  to { transform: translateX(-50%); }
}
.is-rtl .offers-track.is-running,
.is-rtl .offers-track.is-paused {
  animation-name: offers-marquee-rtl;
}
@keyframes offers-marquee-rtl {
  from { transform: translateX(0); }
  to { transform: translateX(50%); }
}
@media (prefers-reduced-motion: reduce) {
  .offers-track { animation: none !important; }
}
</style>
