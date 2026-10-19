<script setup lang="ts">
import { IconHeart } from "@tabler/icons-vue";
import type { PerfumeCard } from "~~/shared/schemas/perfume-card";
import { formatToman } from "~~/shared/utils/mega-menu";

// One Popular card: image, name, "From" price (or an Unavailable label) and a favorite heart. The
// whole card links to the perfume page; the heart sits above that link and reports its toggle to the
// section, which owns the favorites state. Rank 1 is the large card.
defineProps<{ perfume: PerfumeCard; large?: boolean; favorited?: boolean }>();
defineEmits<{ toggle: [] }>();

const { t, locale } = useI18n();
const routes = useShopRoutes();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const nameOf = (name: { fa: string; en: string }) => (locale.value === "en" ? name.en || name.fa : name.fa || name.en);
const altOf = (card: PerfumeCard) => (locale.value === "en" ? card.image.alt.en : card.image.alt.fa) || nameOf(card.name);
</script>

<template>
  <article
    data-slot="popular-card"
    :data-large="large ? 'true' : undefined"
    class="bg-shop-surface rounded-shop-card relative flex flex-col gap-3 p-3"
    :class="large ? 'col-span-2 md:row-span-2 lg:col-span-1 lg:col-start-2' : ''"
  >
    <NuxtLink
      :to="routes.perfume(perfume.slug)"
      class="focus-visible:ring-shop-ring flex flex-1 flex-col gap-3 rounded-lg outline-none focus-visible:ring-2"
      :class="perfume.unavailable ? 'opacity-60 hover:opacity-80' : ''"
    >
      <NuxtImg
        :src="perfume.image.url"
        :alt="altOf(perfume)"
        :width="perfume.image.width"
        :height="perfume.image.height"
        loading="lazy"
        class="rounded-shop-card w-full flex-1 object-cover"
        :class="large ? 'aspect-4/5 lg:aspect-auto lg:min-h-80' : 'aspect-4/3'"
      />
      <span class="flex flex-col gap-0.5 px-1">
        <span class="text-sm font-medium">{{ nameOf(perfume.name) }}</span>
        <span class="text-shop-muted text-xs">
          <template v-if="perfume.unavailable">{{ t("landing.popular.unavailable") }}</template>
          <template v-else>{{ t("landing.popular.fromPrice", { price: formatToman(perfume.fromPriceToman, digits) }) }}</template>
        </span>
      </span>
    </NuxtLink>
    <button
      data-slot="favorite"
      type="button"
      :aria-pressed="favorited ? 'true' : 'false'"
      :aria-label="t('landing.popular.favorite', { name: nameOf(perfume.name) })"
      class="bg-shop-surface/90 text-shop-ink rounded-shop-pill focus-visible:ring-shop-ring absolute end-5 top-5 grid size-8 place-items-center outline-none focus-visible:ring-2"
      @click="$emit('toggle')"
    >
      <IconHeart aria-hidden="true" class="size-4" :class="favorited ? 'fill-current' : ''" />
    </button>
  </article>
</template>
