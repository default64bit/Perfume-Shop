<script setup lang="ts">
import { IconHeart } from "@tabler/icons-vue";
import type { PerfumeCard } from "~~/shared/schemas/perfume-card";
import ShopFromPrice from "~/components/shop/ShopFromPrice.vue";

// One Popular card: image, name, "From" price (or an Unavailable label) and a favorite heart. The
// whole card links to the perfume page; the heart sits above that link and reports its toggle to the
// section, which owns the favorites state. Rank 1 is the large card.
defineProps<{ perfume: PerfumeCard; large?: boolean; favorited?: boolean }>();
defineEmits<{ toggle: [] }>();

const { t, locale } = useI18n();
const routes = useShopRoutes();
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
    >
      <!-- Variants are cropped on the server to the box's shape (4:3, or about 4:5 for the large card,
           whose desktop height comes from spanning two rows), so a square photo is not drawn wider than
           the requested width. -->
      <NuxtImg
        :src="perfume.image.url"
        :alt="altOf(perfume)"
        width="400"
        :height="large ? 500 : 300"
        loading="lazy"
        :sizes="large ? 'sm:100vw md:67vw lg:384px' : 'sm:50vw md:34vw lg:280px'"
        class="rounded-shop-card w-full flex-1 object-cover"
        :class="[large ? 'aspect-4/5 lg:aspect-auto lg:min-h-80' : 'aspect-4/3', perfume.unavailable ? 'opacity-50' : '']"
      />
      <span class="flex flex-col gap-0.5 px-1">
        <span class="text-sm font-medium">{{ nameOf(perfume.name) }}</span>
        <span class="text-shop-muted text-xs">
          <template v-if="perfume.unavailable">{{ t("landing.popular.unavailable") }}</template>
          <ShopFromPrice v-else :unit-toman="perfume.fromPriceToman" :list-toman="perfume.listFromPriceToman" :percentage="perfume.promotionPercentage" />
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
