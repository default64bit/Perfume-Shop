<script setup lang="ts">
/** Figma Landing Hero 9:2 — dark surface + arched carousel */
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'

const { t, locale } = useI18n()
const localePath = useLocalePath()

const props = defineProps<{
  items: Array<{
    slug: string
    nameFa: string
    nameEn: string
    imageUrl?: string
    priceLabel?: string
  }>
}>()

const track = ref<HTMLElement | null>(null)

function scrollBy(dir: 1 | -1) {
  const el = track.value
  if (!el) return
  const delta = Math.min(280, el.clientWidth * 0.7) * dir
  el.scrollBy({ left: delta, behavior: 'smooth' })
}

function nameOf(item: (typeof props.items)[0]) {
  return locale.value === 'fa' ? item.nameFa : item.nameEn
}
</script>

<template>
  <section class="overflow-hidden rounded-b-[2rem] bg-primary text-primary-foreground md:rounded-b-[3rem]">
    <div class="mx-auto max-w-6xl px-4 pb-12 pt-10 md:px-6 md:pb-16 md:pt-14">
      <div class="mx-auto max-w-2xl text-center">
        <p class="inline-flex rounded-full border border-primary-foreground/30 px-3 py-1 text-xs tracking-wide">
          {{ t('landing.heroEyebrow') }}
        </p>
        <h1 class="mt-5 text-3xl font-semibold tracking-tight md:text-5xl">
          {{ t('landing.heroTitle') }}
        </h1>
        <p class="mx-auto mt-4 max-w-lg text-sm text-primary-foreground/75 md:text-base">
          {{ t('landing.heroBody') }}
        </p>
        <Button as-child variant="secondary" class="mt-6 bg-card text-foreground hover:bg-card/90">
          <NuxtLink :to="localePath('/shop')">{{ t('landing.heroCta') }}</NuxtLink>
        </Button>
      </div>

      <div class="relative mt-10">
        <Button
          type="button"
          variant="secondary"
          size="icon"
          class="absolute start-0 top-1/2 z-10 hidden -translate-y-1/2 rounded-full bg-card text-foreground md:inline-flex"
          :aria-label="t('landing.carouselPrev')"
          @click="scrollBy(-1)"
        >
          <ChevronLeft class="h-5 w-5 rtl:rotate-180" />
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="icon"
          class="absolute end-0 top-1/2 z-10 hidden -translate-y-1/2 rounded-full bg-card text-foreground md:inline-flex"
          :aria-label="t('landing.carouselNext')"
          @click="scrollBy(1)"
        >
          <ChevronRight class="h-5 w-5 rtl:rotate-180" />
        </Button>

        <div
          ref="track"
          class="flex gap-4 overflow-x-auto scroll-smooth px-1 pb-2 [-ms-overflow-style:none] [scrollbar-width:none] md:px-12 [&::-webkit-scrollbar]:hidden"
        >
          <NuxtLink
            v-for="item in items"
            :key="item.slug"
            :to="localePath(`/perfume/${item.slug}`)"
            class="relative w-[160px] shrink-0 overflow-hidden rounded-t-full bg-muted/20 md:w-[200px]"
          >
            <div class="aspect-[3/4] overflow-hidden rounded-t-full bg-muted">
              <NuxtImg
                v-if="item.imageUrl"
                :src="item.imageUrl"
                :alt="nameOf(item)"
                class="h-full w-full object-cover"
                sizes="200px"
              />
              <div v-else class="flex h-full items-end justify-center p-4 text-xs text-muted-foreground">
                {{ nameOf(item) }}
              </div>
            </div>
            <Badge
              v-if="item.priceLabel"
              variant="secondary"
              class="absolute bottom-3 start-3 bg-warning text-warning-foreground"
            >
              {{ item.priceLabel }}
            </Badge>
          </NuxtLink>
        </div>
      </div>
    </div>
  </section>
</template>
