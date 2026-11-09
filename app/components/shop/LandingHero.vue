<script setup lang="ts">
import {
  IconChevronLeft,
  IconChevronRight,
  IconPlayerPause,
  IconPlayerPlay,
} from "@tabler/icons-vue";
import { useMediaQuery } from "@vueuse/core";
import type { PerfumeCard } from "~~/shared/schemas/perfume-card";
import { formatToman } from "~~/shared/utils/mega-menu";
import ShopFromPrice from "~/components/shop/ShopFromPrice.vue";
import type { UnwrapRefCarouselApi } from "~/components/ui/carousel/interface";

// Landing hero (landing spec): fixed copy and CTA above an arch-image carousel of perfumes. The
// slides arrive from the landing feed; this component owns presentation and playback only.
const props = defineProps<{
  slides: PerfumeCard[];
  status: "ok" | "failed" | "pending";
}>();
const emit = defineEmits<{ retry: [] }>();

const { t, locale } = useI18n();
const routes = useShopRoutes();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const dir = computed(() => (locale.value === "en" ? "ltr" : "rtl"));
const nameOf = (name: { fa: string; en: string }) =>
  locale.value === "en" ? name.en || name.fa : name.fa || name.en;
const altOf = (card: PerfumeCard) =>
  (locale.value === "en" ? card.image.alt.en : card.image.alt.fa) ||
  nameOf(card.name);

// Slides visible at once: 5 desktop, 3 tablet, about 1.5 on mobile (so more than one slide scrolls).
const isDesktop = useMediaQuery("(min-width: 1024px)");
const isTablet = useMediaQuery("(min-width: 768px)");
const visibleSlots = computed(() =>
  isDesktop.value ? 5 : isTablet.value ? 3 : 1,
);

const hydrated = ref(false);
onMounted(() => (hydrated.value = true));
const api = ref<UnwrapRefCarouselApi>();
const scrollable = computed(
  () => hydrated.value && props.slides.length > visibleSlots.value,
);

const autoplay = useCarouselAutoplay({
  advance: () => api.value?.scrollNext(),
  active: scrollable,
});

// The shared carousel primitive maps ArrowLeft to "previous" in every direction; in RTL the inline
// order is mirrored, so swap the keys before they reach it.
function onKeydownCapture(event: KeyboardEvent) {
  if (
    dir.value !== "rtl" ||
    (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
  )
    return;
  event.preventDefault();
  event.stopPropagation();
  if (event.key === "ArrowLeft") api.value?.scrollNext();
  else api.value?.scrollPrev();
}
</script>

<template>
  <section class="px-4 pt-4 md:px-6" aria-labelledby="landing-hero-title">
    <div
      class="bg-shop-inverse text-shop-inverse-ink rounded-shop-panel shadow-xl relative overflow-hidden px-4 pt-6 pb-8 text-center md:px-16 md:py-16"
    >
      <p
        class="rounded-shop-pill mx-auto inline-block border border-current/25 px-3 py-1 text-xs"
      >
        {{ t("landing.hero.badge") }}
      </p>
      <h1
        id="landing-hero-title"
        class="mx-auto mt-3 max-w-2xl text-[1.75rem] leading-tight font-semibold text-balance md:mt-6 md:text-5xl"
      >
        {{ t("landing.hero.headline") }}
      </h1>
      <p class="mx-auto mt-2 max-w-xl text-[13px] leading-snug opacity-75 md:mt-4 md:text-base md:leading-normal">
        {{ t("landing.hero.subline") }}
      </p>
      <NuxtLink
        data-slot="hero-cta"
        :to="routes.shopPopular()"
        class="bg-shop-inverse-ink text-shop-inverse rounded-shop-pill focus-visible:ring-shop-inverse-ink mt-4 inline-flex h-10.25 items-center justify-center px-6 text-sm font-medium outline-none hover:opacity-90 md:mt-8 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-shop-inverse"
      >
        {{ t("landing.hero.cta") }}
      </NuxtLink>

      <div
        v-if="status === 'ok' && slides.length > 0"
        class="relative mt-6 md:mt-12"
        @keydown.capture="onKeydownCapture"
      >
        <div
          @pointerenter="autoplay.handlers.onPointerEnter"
          @pointerleave="autoplay.handlers.onPointerLeave"
          @focusin="autoplay.handlers.onFocusIn"
          @focusout="autoplay.handlers.onFocusOut"
          @touchstart.passive="autoplay.handlers.onTouchStart"
          @touchend="autoplay.handlers.onTouchEnd"
          @touchcancel="autoplay.handlers.onTouchEnd"
        >
          <Carousel
            :opts="{
              loop: true,
              align: 'start',
              direction: dir,
              slidesToScroll: 1,
            }"
            :aria-label="t('landing.hero.carouselLabel')"
            class="text-start"
            @init-api="api = $event"
          >
            <CarouselContent :aria-live="autoplay.live.value">
              <CarouselItem
                v-for="(slide, index) in slides"
                :key="slide.slug"
                class="basis-2/3 md:basis-1/3 lg:basis-1/5"
                :aria-label="
                  t('landing.hero.slideLabel', {
                    index:
                      digits === 'fa'
                        ? formatToman(index + 1, 'fa')
                        : index + 1,
                    total:
                      digits === 'fa'
                        ? formatToman(slides.length, 'fa')
                        : slides.length,
                  })
                "
              >
                <NuxtLink
                  data-slot="hero-slide"
                  :to="routes.perfume(slide.slug)"
                  class="focus-visible:ring-shop-inverse-ink group block outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-shop-inverse"
                >
                  <span
                    class="relative block aspect-3/4 overflow-hidden rounded-t-full rounded-b-2xl bg-white/10"
                  >
                    <!-- The slide is a 3:4 box (basis 2/3, md 1/3, lg 1/5 of the panel), so each variant is
                         cropped to 3:4 on the server: a square photo covering the box would otherwise be
                         drawn a third wider than the requested width. -->
                    <NuxtImg
                      :src="slide.image.url"
                      :alt="altOf(slide)"
                      :width="300"
                      :height="400"
                      :loading="index === 0 ? 'eager' : 'lazy'"
                      :fetchpriority="index === 0 ? 'high' : undefined"
                      :preload="index === 0"
                      sizes="sm:67vw md:34vw lg:20vw"
                      densities="x1 x2 x3"
                      class="size-full object-cover"
                      :class="slide.unavailable ? 'opacity-50' : ''"
                    />
                    <span
                      class="bg-shop-surface text-shop-ink rounded-[1px] absolute inset-x-0 bottom-3 mx-auto w-fit px-3 py-1 text-xs font-medium"
                    >
                      <template v-if="slide.unavailable">{{ t("landing.hero.unavailable") }}</template>
                      <ShopFromPrice v-else :unit-toman="slide.fromPriceToman" :list-toman="slide.listFromPriceToman" :percentage="slide.promotionPercentage" />
                    </span>
                  </span>
                  <span class="mt-3 block text-center text-sm font-medium">{{
                    nameOf(slide.name)
                  }}</span>
                </NuxtLink>
              </CarouselItem>
            </CarouselContent>
          </Carousel>

          <template v-if="scrollable">
            <IconButton
              data-slot="hero-prev"
              :label="t('landing.hero.prev')"
              class="bg-shop-surface text-shop-ink absolute start-0 top-1/3 z-10"
              @click="api?.scrollPrev()"
            >
              <IconChevronLeft
                aria-hidden="true"
                class="size-5 rtl:rotate-180"
              />
            </IconButton>
            <IconButton
              data-slot="hero-next"
              :label="t('landing.hero.next')"
              class="bg-shop-surface text-shop-ink absolute end-0 top-1/3 z-10"
              @click="api?.scrollNext()"
            >
              <IconChevronRight
                aria-hidden="true"
                class="size-5 rtl:rotate-180"
              />
            </IconButton>
          </template>
        </div>
        <IconButton
          v-if="scrollable && autoplay.canAutoplay.value"
          data-slot="hero-playpause"
          :label="
            autoplay.userPaused.value
              ? t('landing.hero.play')
              : t('landing.hero.pause')
          "
          :aria-pressed="autoplay.userPaused.value"
          class="bg-shop-surface text-shop-ink mx-auto mt-6"
          @click="autoplay.toggle"
        >
          <IconPlayerPlay
            v-if="autoplay.userPaused.value"
            aria-hidden="true"
            class="size-5"
          />
          <IconPlayerPause v-else aria-hidden="true" class="size-5" />
        </IconButton>
      </div>

      <div
        v-else
        class="mt-12 flex min-h-64 flex-col items-center justify-center gap-4 text-sm opacity-80"
      >
        <template v-if="status === 'failed'">
          <p data-slot="hero-error" role="status">
            {{ t("landing.hero.error") }}
          </p>
          <button
            data-slot="hero-retry"
            type="button"
            class="bg-shop-inverse-ink text-shop-inverse rounded-shop-pill h-10.25 px-5 font-medium"
            @click="emit('retry')"
          >
            {{ t("landing.hero.retry") }}
          </button>
        </template>
        <p v-else-if="status === 'ok'" data-slot="hero-empty">
          {{ t("landing.hero.empty") }}
        </p>
      </div>
    </div>
  </section>
</template>
