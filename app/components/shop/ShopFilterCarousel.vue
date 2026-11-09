<script setup lang="ts" generic="T">
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-vue";
import { Carousel, CarouselContent, CarouselItem } from "~/components/ui/carousel";

// One filter row that holds more options than fit (Notes, Brands): a touch-drag carousel in the
// locale's direction with prev/next controls outside the track, as in the bottle-size picker. Each
// control disables when there is nothing more that way; a focused option is scrolled into view.
defineProps<{ items: T[]; itemKey: (item: T) => string; label: string }>();
defineSlots<{ default: (props: { item: T }) => unknown }>();

const { t, locale } = useI18n();
const dir = computed(() => (locale.value === "en" ? "ltr" : "rtl"));
const options = computed(() => ({ ...pillCarouselOptions(dir.value), align: "start" as const }));
const scroll = useActivePillScroll(ref(-1), dir.value);

const arrowClass =
  "border-shop-line bg-shop-surface text-shop-ink hover:bg-shop-soft focus-visible:ring-shop-ring ring-offset-shop-bg rounded-shop-pill inline-grid size-7 shrink-0 place-items-center border outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-40";
</script>

<template>
  <Carousel
    v-slot="{ canScrollPrev, canScrollNext, scrollPrev, scrollNext }"
    :key="dir"
    :opts="options"
    class="outline-none"
    @init-api="scroll.onInit"
    @keydown.capture="scroll.onKeydownCapture"
  >
    <div class="flex items-center gap-1">
      <button type="button" data-slot="filter-carousel-prev" :class="arrowClass" :disabled="!canScrollPrev" :aria-label="t('shop.catalog.filters.prev', { group: label })" @click="scrollPrev">
        <IconChevronLeft aria-hidden="true" class="size-4 rtl:rotate-180" />
      </button>
      <div class="min-w-0 flex-1">
        <CarouselContent class="-ms-2 py-1">
          <CarouselItem v-for="item in items" :key="itemKey(item)" class="basis-auto ps-2">
            <slot :item="item" />
          </CarouselItem>
        </CarouselContent>
      </div>
      <button type="button" data-slot="filter-carousel-next" :class="arrowClass" :disabled="!canScrollNext" :aria-label="t('shop.catalog.filters.next', { group: label })" @click="scrollNext">
        <IconChevronRight aria-hidden="true" class="size-4 rtl:rotate-180" />
      </button>
    </div>
  </Carousel>
</template>
