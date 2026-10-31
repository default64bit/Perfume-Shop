<script setup lang="ts">
import type { UnwrapRefCarouselApi } from "@/components/ui/carousel/interface";
import { Carousel, CarouselContent, CarouselItem } from "@/components/ui/carousel";
import type { PerfumeDetail } from "~~/shared/schemas/perfume-detail";

// The dedicated page's photos: one large framed carousel (object-cover, swipe and arrow keys mirrored
// in RTL, no autoplay) and, with two or more photos, a row of small thumbnails that is a carousel
// of its own. The two stay in sync: a thumbnail opens its photo, and swiping the large photo scrolls
// the current thumbnail into view. The frame keeps the `soft` background while a photo loads.
const props = defineProps<{ images: PerfumeDetail["images"]; name: string }>();

const { t, locale } = useI18n();
const dir = computed(() => (locale.value === "en" ? "ltr" : "rtl"));
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));

const api = ref<UnwrapRefCarouselApi>();
const thumbs = ref<UnwrapRefCarouselApi>();
const current = ref(0);
function onInit(embla: UnwrapRefCarouselApi) {
  api.value = embla;
  const sync = () => (current.value = embla?.selectedScrollSnap() ?? 0);
  embla?.on("select", sync);
  embla?.on("reInit", sync);
  sync();
}
watch(current, (index) => thumbs.value?.scrollTo(index));

// The carousel primitive maps ArrowLeft to "previous"; in RTL the left arrow means "next".
function onKeydown(event: KeyboardEvent) {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  event.stopPropagation();
  const forward = (event.key === "ArrowRight") === (dir.value === "ltr");
  if (forward) api.value?.scrollNext();
  else api.value?.scrollPrev();
}
const altOf = (image: PerfumeDetail["images"][number]) => image.alt[lang.value] || props.name;
</script>

<template>
  <div data-slot="perfume-gallery" class="flex min-w-0 flex-col gap-3">
    <div class="bg-shop-soft rounded-shop-panel relative overflow-hidden" @keydown.capture="onKeydown">
      <Carousel
        :opts="{ direction: dir, loop: false, watchDrag: images.length > 1 }"
        :aria-label="t('shop.perfume.gallery.label', { name })"
        @init-api="onInit"
      >
        <CarouselContent class="ms-0">
          <CarouselItem v-for="(image, index) in images" :key="image.url" class="ps-0" :aria-label="t('shop.perfume.gallery.slide', { n: index + 1, total: images.length })">
            <NuxtImg
              :src="image.url"
              :alt="altOf(image)"
              :width="image.width"
              :height="image.height"
              :loading="index === 0 ? 'eager' : 'lazy'"
              :fetchpriority="index === 0 ? 'high' : undefined"
              sizes="(min-width: 1024px) 560px, 100vw"
              class="aspect-square size-full object-cover"
            />
          </CarouselItem>
        </CarouselContent>
      </Carousel>
      <slot name="overlay" />
    </div>

    <Carousel
      v-if="images.length > 1"
      :key="dir"
      data-slot="gallery-thumbs"
      :opts="{ direction: dir, dragFree: true, containScroll: 'keepSnaps' }"
      :aria-label="t('shop.perfume.gallery.thumbs', { name })"
      @init-api="(embla: UnwrapRefCarouselApi) => (thumbs = embla)"
    >
      <CarouselContent class="-ms-2">
        <CarouselItem v-for="(image, index) in images" :key="image.url" class="basis-auto ps-2">
          <button
            type="button"
            data-slot="gallery-thumb"
            :aria-label="t('shop.perfume.gallery.goTo', { n: index + 1, total: images.length })"
            :aria-current="index === current ? 'true' : undefined"
            class="bg-shop-soft rounded-shop-card focus-visible:ring-shop-ring block size-16 cursor-pointer overflow-hidden border-2 outline-none focus-visible:ring-2 lg:size-18"
            :class="index === current ? 'border-shop-ink' : 'border-transparent opacity-70 hover:opacity-100'"
            @click="api?.scrollTo(index)"
          >
            <NuxtImg :src="image.url" alt="" width="144" height="144" loading="lazy" class="size-full object-cover" />
          </button>
        </CarouselItem>
      </CarouselContent>
    </Carousel>
  </div>
</template>
