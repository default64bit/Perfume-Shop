<script setup lang="ts">
import { IconChevronLeft, IconChevronRight, IconPlayerPause, IconPlayerPlay } from "@tabler/icons-vue";
import { OFFERS, SPECIMENS, promotedPrice } from "./offers-data";

// Variant A — Billboard pair. Thin title ticker over two equal campaign banners.
// The banners autoplay on the same rules as the landing hero: every 4 seconds, paused by
// hover, focus, touch and a hidden tab, stopped under reduced motion, with its own Pause/Play.
const emit = defineEmits<{ state: [line: string] }>();
const { lang, labels, text, amount, href, digits } = useOfferLocale();
const { reduced, locked, hovering, focused, playing, onFocusOut, toggle } = useMarqueePause();

const index = ref(0);
const count = OFFERS.length;
const shown = computed(() => [OFFERS[index.value]!, OFFERS[(index.value + 1) % count]!]);
const cardLive = ref("");
const cardsReady = ref(false);
onMounted(() => (cardsReady.value = true));

function step(direction: number) {
  index.value = (index.value + direction + count) % count;
  cardLive.value = text(shown.value[0]!.title);
}

const cards = useCarouselAutoplay({
  advance: () => step(1),
  active: computed(() => cardsReady.value && count > 1),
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

const cardsMotion = computed(() => {
  if (!cards.canAutoplay.value) return "static";
  if (cards.userPaused.value) return "paused";
  if (!cards.running.value) return "paused (hover or focus)";
  return "playing";
});

const stateLine = computed(() => `marquee ${motion.value} · cards ${cardsMotion.value} · pair at ${index.value + 1} of ${count}`);

watchEffect(() => {
  emit("state", stateLine.value);
});
</script>

<template>
  <section class="mt-6" data-variant="a" :class="lang === 'en' ? 'is-ltr' : 'is-rtl'" aria-labelledby="offers-prototype-title">
    <h2 id="offers-prototype-title" class="sr-only">{{ labels.offers }}</h2>
    <p class="sr-only" :aria-live="cards.live.value">{{ cardLive }}</p>

    <div
      class="bg-shop-inverse text-shop-inverse-ink flex items-center"
      :aria-label="labels.marquee"
      @mouseenter="hovering = true"
      @mouseleave="hovering = false"
    >
      <button
        v-if="!reduced"
        type="button"
        class="hover:bg-shop-inverse-ink/10 focus-visible:ring-shop-inverse-ink ms-2 grid size-9 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-2"
        :aria-pressed="locked"
        :aria-label="locked ? labels.play : labels.pause"
        @click="toggle"
      >
        <IconPlayerPlay v-if="locked" aria-hidden="true" class="size-5" />
        <IconPlayerPause v-else aria-hidden="true" class="size-5" />
      </button>
      <ul v-if="reduced" class="flex flex-1 flex-wrap gap-x-4 gap-y-1 px-4 py-3 text-sm" @focusin="focused = true" @focusout="onFocusOut">
        <li v-for="offer in OFFERS" :key="offer.id">
          <a :href="href(offer.id)" class="focus-visible:ring-shop-inverse-ink rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2">{{ text(offer.title) }}</a>
        </li>
      </ul>
      <div v-else class="min-w-0 flex-1 overflow-hidden" @focusin="focused = true" @focusout="onFocusOut">
        <div class="offers-track flex w-max" :class="playing ? 'is-running' : 'is-paused'">
          <ul v-for="copy in 2" :key="copy" class="flex items-center" :aria-hidden="copy === 2 ? 'true' : undefined">
            <li v-for="offer in OFFERS" :key="`${copy}-${offer.id}`" class="flex items-center">
              <a
                :href="href(offer.id)"
                :tabindex="copy === 2 ? -1 : undefined"
                class="focus-visible:ring-shop-inverse-ink px-4 py-3 text-sm whitespace-nowrap rounded-sm outline-none hover:underline focus-visible:ring-2"
              >{{ text(offer.title) }}</a>
              <span aria-hidden="true" class="opacity-40">✦</span>
            </li>
          </ul>
        </div>
      </div>
    </div>

    <div class="mt-4 px-4 md:px-6">
      <div class="mb-3 flex items-center justify-between gap-3">
        <p class="text-lg font-semibold">{{ labels.offers }}</p>
        <div class="flex gap-2">
          <IconButton :label="labels.prev" @click="step(-1)">
            <IconChevronLeft aria-hidden="true" class="size-5 rtl:rotate-180" />
          </IconButton>
          <IconButton
            v-if="cards.canAutoplay.value"
            :label="cards.userPaused.value ? labels.playCards : labels.pauseCards"
            :aria-pressed="cards.userPaused.value"
            @click="cards.toggle"
          >
            <IconPlayerPlay v-if="cards.userPaused.value" aria-hidden="true" class="size-5" />
            <IconPlayerPause v-else aria-hidden="true" class="size-5" />
          </IconButton>
          <IconButton :label="labels.next" @click="step(1)">
            <IconChevronRight aria-hidden="true" class="size-5 rtl:rotate-180" />
          </IconButton>
        </div>
      </div>
      <div
        :key="index"
        class="offers-swap grid grid-cols-1 gap-3 md:grid-cols-2"
        @pointerenter="cards.handlers.onPointerEnter"
        @pointerleave="cards.handlers.onPointerLeave"
        @focusin="cards.handlers.onFocusIn"
        @focusout="cards.handlers.onFocusOut"
        @touchstart.passive="cards.handlers.onTouchStart"
        @touchend="cards.handlers.onTouchEnd"
        @touchcancel="cards.handlers.onTouchEnd"
      >
        <article
          v-for="(offer, position) in shown"
          :key="offer.id"
          class="relative isolate min-h-56 overflow-hidden rounded-shop-panel md:min-h-72"
          :class="position === 1 ? 'max-md:hidden' : ''"
        >
          <div class="absolute inset-0">
            <OfferStandIn class="size-full" :image="offer.image" :tint="offer.tint" />
          </div>
          <a
            :href="href(offer.id)"
            class="focus-visible:ring-shop-ring relative z-10 flex min-h-56 flex-col p-6 outline-none focus-visible:ring-2 md:min-h-72"
            :class="[ink(offer), offer.image ? 'justify-end' : 'items-center justify-center text-center']"
          >
            <span class="text-6xl leading-none font-semibold md:text-7xl" dir="ltr">{{ digits(offer.pct) }}<span class="text-3xl">%</span></span>
            <span class="mt-3 text-xl font-semibold">{{ text(offer.title) }}</span>
            <span v-if="offer.subtitle" class="mt-1 text-sm opacity-80">{{ text(offer.subtitle) }}</span>
          </a>
        </article>
      </div>
    </div>

    <PrototypePriceFrame :state="stateLine">
      <template #shop>
        <article class="bg-shop-surface border-shop-line max-w-56 overflow-hidden rounded-shop-card border">
          <OfferStandIn image tint="lavender" class="aspect-4/3 w-full" />
          <div class="flex flex-col gap-0.5 p-3">
            <p class="text-shop-muted text-[11px]">{{ text(shop.brand) }}</p>
            <p class="text-sm font-semibold">{{ text(shop.name) }}</p>
            <p class="text-shop-muted text-xs">{{ labels.ml(digits(shop.sizeMl)) }}</p>
            <p class="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span class="text-sm font-semibold">{{ labels.money(amount(shopPaid)) }}</span>
              <s class="text-shop-muted text-xs">{{ labels.money(amount(shop.list)) }}</s>
              <span dir="ltr" class="bg-shop-tint-rose text-shop-ink rounded-shop-pill px-1.5 py-0.5 text-[11px] font-medium">-{{ digits(shop.pct) }}%</span>
            </p>
          </div>
        </article>
      </template>
      <template #from>
        <article class="bg-shop-surface border-shop-line max-w-56 overflow-hidden rounded-shop-card border">
          <OfferStandIn image tint="sage" class="aspect-4/3 w-full" />
          <div class="flex flex-col gap-0.5 p-3">
            <p class="text-shop-muted text-[11px]">{{ text(from.brand) }}</p>
            <p class="text-sm font-semibold">{{ text(from.name) }}</p>
            <p class="text-shop-muted text-xs">{{ labels.ml(digits(from.sizeMl)) }}</p>
            <p class="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span class="text-sm font-semibold">{{ labels.fromPrice(amount(fromPaid)) }}</span>
              <s class="text-shop-muted text-xs">{{ labels.money(amount(from.list)) }}</s>
              <span dir="ltr" class="bg-shop-tint-rose text-shop-ink rounded-shop-pill px-1.5 py-0.5 text-[11px] font-medium">-{{ digits(from.pct) }}%</span>
            </p>
          </div>
        </article>
      </template>
      <template #unavailable>
        <article class="bg-shop-surface border-shop-line max-w-56 overflow-hidden rounded-shop-card border">
          <OfferStandIn image tint="rose" class="aspect-4/3 w-full opacity-50" />
          <div class="p-3">
            <p class="text-shop-muted text-[11px]">{{ text(SPECIMENS.unavailable.brand) }}</p>
            <p class="text-shop-muted text-sm font-semibold">{{ text(SPECIMENS.unavailable.name) }}</p>
            <p class="text-shop-destructive mt-1 text-sm font-medium">{{ labels.unavailable }}</p>
          </div>
        </article>
      </template>
      <template #cart>
        <div class="flex items-start gap-3">
          <OfferStandIn image tint="rose" class="h-20 w-16 shrink-0 rounded-xl" />
          <div class="min-w-0">
            <p class="truncate text-sm font-medium">{{ text(cart.name) }}</p>
            <p class="text-shop-muted text-xs">{{ labels.ml(digits(cart.sizeMl)) }} · {{ labels.qty(digits(cart.qty)) }}</p>
            <p class="mt-1 flex flex-wrap items-baseline gap-x-2">
              <span class="text-sm font-semibold">{{ labels.money(amount(cartPaid)) }}</span>
              <s class="text-shop-muted text-xs">{{ labels.money(amount(cart.list)) }}</s>
              <span dir="ltr" class="bg-shop-tint-rose rounded-shop-pill px-1.5 text-[11px] font-medium">-{{ digits(cart.pct) }}%</span>
            </p>
            <p class="mt-1 text-sm font-semibold">{{ labels.subtotal }} {{ labels.money(amount(cartPaid * cart.qty)) }}</p>
          </div>
        </div>
      </template>
      <template #checkout>
        <div class="flex items-center gap-3">
          <OfferStandIn image tint="lavender" class="size-14 shrink-0 rounded-xl" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium">{{ text(checkout.name) }}</p>
            <p class="text-shop-muted text-xs">{{ labels.ml(digits(checkout.sizeMl)) }} · {{ labels.qty(digits(checkout.qty)) }}</p>
          </div>
          <p class="flex shrink-0 flex-col items-end gap-0.5">
            <span class="text-sm font-semibold">{{ labels.money(amount(checkoutPaid * checkout.qty)) }}</span>
            <s class="text-shop-muted text-xs">{{ labels.money(amount(checkout.list)) }}</s>
            <span dir="ltr" class="bg-shop-tint-rose rounded-shop-pill px-1.5 text-[11px] font-medium">-{{ digits(checkout.pct) }}%</span>
          </p>
        </div>
      </template>
      <template #order>
        <div class="flex items-center gap-3">
          <OfferStandIn image tint="sage" class="size-14 shrink-0 rounded-xl" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium">{{ text(order.name) }}</p>
            <p class="text-shop-muted text-xs">{{ labels.ml(digits(order.sizeMl)) }} · {{ labels.qty(digits(order.qty)) }}</p>
          </div>
          <p class="flex shrink-0 flex-col items-end gap-0.5">
            <span class="text-sm font-semibold">{{ labels.money(amount(orderPaid)) }}</span>
            <s class="text-shop-muted text-xs">{{ labels.money(amount(order.list)) }}</s>
            <span dir="ltr" class="bg-shop-tint-rose rounded-shop-pill px-1.5 text-[11px] font-medium">-{{ digits(order.pct) }}%</span>
          </p>
        </div>
      </template>
    </PrototypePriceFrame>
  </section>
</template>

<style scoped>
.offers-track.is-running,
.offers-track.is-paused {
  animation: offers-marquee 36s linear infinite;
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
.offers-swap {
  animation: offers-swap 280ms ease;
}
@keyframes offers-swap {
  from { opacity: 0.4; }
  to { opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .offers-track { animation: none !important; }
  .offers-swap { animation: none; }
}
</style>
