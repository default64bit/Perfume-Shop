<script setup lang="ts">
import type { UnwrapRefCarouselApi } from "@/components/ui/carousel/interface";
import { Carousel, CarouselContent, CarouselItem } from "@/components/ui/carousel";
import type { PerfumeDetail } from "~~/shared/schemas/perfume-detail";

// The perfume's photos on the shadcn carousel (shop-page spec "Image slider"): primary first, swipe
// and arrow keys (mirrored in RTL), no autoplay, no thumbnails or counter. With two or more photos,
// one bullet per photo sits bottom-centre over the image as a button that names its position and
// whether it is current. The area keeps the `soft` background while a photo loads.
const props = defineProps<{ images: PerfumeDetail["images"]; name: string; unavailable?: boolean }>();

const { t, locale } = useI18n();
const dir = computed(() => (locale.value === "en" ? "ltr" : "rtl"));
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));

const api = ref<UnwrapRefCarouselApi>();
const current = ref(0);
function onInit(embla: UnwrapRefCarouselApi) {
  api.value = embla;
  const sync = () => (current.value = embla?.selectedScrollSnap() ?? 0);
  embla?.on("select", sync);
  embla?.on("reInit", sync);
  sync();
}

// The carousel primitive maps ArrowLeft to "previous"; in RTL the left arrow means "next".
function onKeydown(event: KeyboardEvent) {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  event.stopPropagation();
  const forward = (event.key === "ArrowRight") === (dir.value === "ltr");
  if (forward) api.value?.scrollNext();
  else api.value?.scrollPrev();
}
const goTo = (index: number) => api.value?.scrollTo(index);
const altOf = (image: PerfumeDetail["images"][number]) => image.alt[lang.value] || props.name;
</script>

<template>
  <div data-slot="perfume-gallery" class="bg-shop-soft rounded-shop-card relative overflow-hidden" @keydown.capture="onKeydown">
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
            sizes="(min-width: 1024px) 400px, 100vw"
            class="aspect-square size-full object-cover"
          />
        </CarouselItem>
      </CarouselContent>
    </Carousel>
    <div v-if="images.length > 1" data-slot="gallery-bullets" class="absolute inset-x-0 bottom-3 flex justify-center gap-1">
      <button
        v-for="(image, index) in images"
        :key="image.url"
        type="button"
        data-slot="gallery-bullet"
        :aria-label="t('shop.perfume.gallery.goTo', { n: index + 1, total: images.length })"
        :aria-current="index === current ? 'true' : undefined"
        class="focus-visible:ring-shop-ring grid size-6 cursor-pointer place-items-center rounded-full outline-none focus-visible:ring-2"
        @click="goTo(index)"
      >
        <span
          aria-hidden="true"
          class="block rounded-full shadow-shop-sm ring-1 ring-black/20 transition-[width,background-color] motion-reduce:transition-none"
          :class="index === current ? 'bg-shop-surface h-2 w-5' : 'bg-shop-surface/60 size-2'"
        />
      </button>
    </div>
  </div>
</template>
