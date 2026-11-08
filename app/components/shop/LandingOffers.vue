<script setup lang="ts">
import { IconChevronLeft, IconChevronRight, IconPlayerPause, IconPlayerPlay } from "@tabler/icons-vue";
import { useMediaQuery } from "@vueuse/core";
import type { Offer } from "~~/shared/schemas/landing";
import { formatToman } from "~~/shared/utils/mega-menu";
import type { UnwrapRefCarouselApi } from "~/components/ui/carousel/interface";

// Landing Offers (promotions spec "Landing Offers"): a title ticker and a banner pair, each item a link to
// the shop filtered to that Promotion. The parent renders this only when at least one list has items.
const props = defineProps<{ ticker: Offer[]; banners: Offer[] }>();

const { t, locale } = useI18n();
const routes = useShopRoutes();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const dir = computed(() => (locale.value === "en" ? "ltr" : "rtl"));
const pick = (value: { fa: string; en: string }) => (locale.value === "en" ? value.en || value.fa : value.fa || value.en);
const href = (offer: Offer) => routes.shopState({ promotion: offer.id });
const percent = (offer: Offer) => t("landing.offers.percent", { percent: digits.value === "fa" ? formatToman(offer.percentage, "fa") : offer.percentage });
const number = (n: number) => (digits.value === "fa" ? formatToman(n, "fa") : n);

const hydrated = ref(false);
onMounted(() => (hydrated.value = true));
const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

// Ticker: a looping track of two copies (the second hidden from assistive technology). It pauses on hover and
// focus, and by the user's Pause. Under reduced motion it is a static wrapped list with no Pause control.
const tickerPaused = ref(false);
const tickerHeld = ref(false);

// Banners: two panels from md up, one below. The carousel and its autoplay run only when there are more
// banners than panels in view, so one or two banners just sit.
const isMedium = useMediaQuery("(min-width: 768px)");
const visibleSlots = computed(() => (isMedium.value ? 2 : 1));
const scrollable = computed(() => hydrated.value && props.banners.length > visibleSlots.value);
const api = ref<UnwrapRefCarouselApi>();
const autoplay = useCarouselAutoplay({ advance: () => api.value?.scrollNext(), active: scrollable });

// The shared carousel primitive maps ArrowLeft to "previous" in every direction; swap in RTL.
function onKeydownCapture(event: KeyboardEvent) {
  if (dir.value !== "rtl" || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.key === "ArrowLeft") api.value?.scrollNext();
  else api.value?.scrollPrev();
}
</script>

<template>
  <section data-slot="landing-offers" class="px-4 pt-6 md:px-6" aria-labelledby="landing-offers-title">
    <h2 id="landing-offers-title" class="sr-only">{{ t("landing.offers.sectionLabel") }}</h2>

    <div
v-if="ticker.length > 0" data-slot="offers-ticker" class="bg-shop-surface text-shop-ink rounded-shop-pill border-shop-border relative flex items-center overflow-hidden border"
      :class="reducedMotion ? 'min-h-12 py-2' : 'h-12'">
      <div
        class="min-w-0 flex-1 overflow-hidden"
        :class="reducedMotion ? '' : 'h-full'"
        role="region"
        :aria-label="t('landing.offers.tickerLabel')"
        @pointerenter="tickerHeld = true"
        @pointerleave="tickerHeld = false"
        @focusin="tickerHeld = true"
        @focusout="tickerHeld = false"
      >
        <ul v-if="reducedMotion" data-slot="offers-ticker-static" class="flex flex-wrap items-center gap-x-6 gap-y-1 px-5">
          <li v-for="offer in ticker" :key="offer.id">
            <NuxtLink :to="href(offer)" class="focus-visible:ring-shop-ring rounded-sm text-sm font-medium outline-none hover:underline focus-visible:ring-2">{{ pick(offer.title) }}</NuxtLink>
          </li>
        </ul>
        <div v-else class="offers-track flex h-full w-max items-center" :class="{ 'offers-track-paused': tickerPaused || tickerHeld }" :dir="dir">
          <ul v-for="copy in 2" :key="copy" class="flex shrink-0 items-center gap-8 pe-8 ps-5" :aria-hidden="copy === 2 ? 'true' : undefined" :inert="copy === 2 ? true : undefined">
            <li v-for="offer in ticker" :key="offer.id" class="shrink-0">
              <NuxtLink :to="href(offer)" :tabindex="copy === 2 ? -1 : undefined" class="focus-visible:ring-shop-ring rounded-sm text-sm font-medium whitespace-nowrap outline-none hover:underline focus-visible:ring-2">{{ pick(offer.title) }}</NuxtLink>
            </li>
          </ul>
        </div>
      </div>
      <IconButton
        v-if="!reducedMotion"
        data-slot="offers-ticker-playpause"
        :label="tickerPaused ? t('landing.offers.tickerPlay') : t('landing.offers.tickerPause')"
        :aria-pressed="tickerPaused"
        class="me-1 shrink-0"
        @click="tickerPaused = !tickerPaused"
      >
        <IconPlayerPlay v-if="tickerPaused" aria-hidden="true" class="size-4" />
        <IconPlayerPause v-else aria-hidden="true" class="size-4" />
      </IconButton>
    </div>

    <div v-if="banners.length > 0" data-slot="offers-banners" class="relative" :class="ticker.length > 0 ? 'mt-4' : ''" @keydown.capture="onKeydownCapture">
      <div
        @pointerenter="autoplay.handlers.onPointerEnter"
        @pointerleave="autoplay.handlers.onPointerLeave"
        @focusin="autoplay.handlers.onFocusIn"
        @focusout="autoplay.handlers.onFocusOut"
        @touchstart.passive="autoplay.handlers.onTouchStart"
        @touchend="autoplay.handlers.onTouchEnd"
        @touchcancel="autoplay.handlers.onTouchEnd"
      >
        <Carousel :opts="{ loop: banners.length > 2, align: 'start', direction: dir, slidesToScroll: 1, watchDrag: banners.length > 2 }" :aria-label="t('landing.offers.bannersLabel')" class="text-start" @init-api="api = $event">
          <CarouselContent :aria-live="autoplay.live.value">
            <CarouselItem
              v-for="(offer, index) in banners"
              :key="offer.id"
              :class="banners.length === 1 ? 'basis-full' : 'basis-full md:basis-1/2'"
              :aria-label="t('landing.offers.slideLabel', { index: number(index + 1), total: number(banners.length) })"
            >
              <NuxtLink
                data-slot="offers-banner"
                :to="href(offer)"
                class="focus-visible:ring-shop-ring rounded-shop-panel group relative flex h-56 overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-offset-2 md:h-64"
                :class="offer.image ? 'text-white' : 'bg-shop-inverse text-shop-inverse-ink items-center justify-center text-center'"
              >
                <template v-if="offer.image">
                  <NuxtImg
                    :src="offer.image.url"
                    :alt="(locale === 'en' ? offer.image.alt.en : offer.image.alt.fa) || pick(offer.title)"
                    :width="offer.image.width"
                    :height="offer.image.height"
                    loading="lazy"
                    sizes="sm:100vw md:50vw lg:640px"
                    class="absolute inset-0 size-full object-cover"
                  />
                  <span aria-hidden="true" class="absolute inset-0 bg-linear-to-t from-black/70 via-black/30 to-transparent" />
                  <span class="relative mt-auto flex flex-col gap-1 p-6">
                    <span class="text-5xl leading-none font-semibold">{{ percent(offer) }}</span>
                    <span class="text-lg font-medium">{{ pick(offer.title) }}</span>
                    <span v-if="offer.subtitle" class="text-sm opacity-90">{{ pick(offer.subtitle) }}</span>
                  </span>
                </template>
                <span v-else class="flex flex-col items-center gap-2 p-6">
                  <span class="text-6xl leading-none font-semibold">{{ percent(offer) }}</span>
                  <span class="text-lg font-medium">{{ pick(offer.title) }}</span>
                  <span v-if="offer.subtitle" class="text-sm opacity-80">{{ pick(offer.subtitle) }}</span>
                </span>
              </NuxtLink>
            </CarouselItem>
          </CarouselContent>
        </Carousel>

        <template v-if="scrollable">
          <IconButton data-slot="offers-prev" :label="t('landing.offers.prev')" class="bg-shop-surface text-shop-ink absolute start-2 top-1/2 z-10 -translate-y-1/2" @click="api?.scrollPrev()">
            <IconChevronLeft aria-hidden="true" class="size-5 rtl:rotate-180" />
          </IconButton>
          <IconButton data-slot="offers-next" :label="t('landing.offers.next')" class="bg-shop-surface text-shop-ink absolute end-2 top-1/2 z-10 -translate-y-1/2" @click="api?.scrollNext()">
            <IconChevronRight aria-hidden="true" class="size-5 rtl:rotate-180" />
          </IconButton>
        </template>
      </div>
      <IconButton
        v-if="scrollable && autoplay.canAutoplay.value"
        data-slot="offers-playpause"
        :label="autoplay.userPaused.value ? t('landing.offers.play') : t('landing.offers.pause')"
        :aria-pressed="autoplay.userPaused.value"
        class="bg-shop-surface text-shop-ink mx-auto mt-4"
        @click="autoplay.toggle"
      >
        <IconPlayerPlay v-if="autoplay.userPaused.value" aria-hidden="true" class="size-5" />
        <IconPlayerPause v-else aria-hidden="true" class="size-5" />
      </IconButton>
    </div>
  </section>
</template>

<style scoped>
/* Scrolls with the reading direction: left in LTR, right in RTL. The second copy makes the loop seamless. */
.offers-track {
  animation: offers-marquee 40s linear infinite;
}
.offers-track[dir="rtl"] {
  animation-name: offers-marquee-rtl;
}
.offers-track-paused {
  animation-play-state: paused;
}
@keyframes offers-marquee {
  to {
    transform: translateX(-50%);
  }
}
@keyframes offers-marquee-rtl {
  to {
    transform: translateX(50%);
  }
}
@media (prefers-reduced-motion: reduce) {
  .offers-track {
    animation: none;
  }
}
</style>
