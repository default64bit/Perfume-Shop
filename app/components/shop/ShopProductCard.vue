<script setup lang="ts">
import type { ShopPerfumeCard } from "~~/shared/schemas/catalog-list";
import { formatToman } from "~~/shared/utils/mega-menu";

// One shop grid card (Figma `Shop product` 61:87): below `lg` the compact card (149 x 132 photo, no
// notes line), from `lg` the desktop card (392 x 248 photo with the notes line). It is one component
// with responsive classes, so the markup never differs between the server and the client. The name
// is the card's link (stretched over the whole card), so the accessible name is the perfume's name
// and the dialog opener can later intercept a plain click on it. The favorite heart is added by the
// grid's favorites slice; nothing here reserves a placeholder for it.
const props = defineProps<{ perfume: ShopPerfumeCard; priority?: boolean }>();

const { t, locale } = useI18n();
const routes = useShopRoutes();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const nameOf = (name: { fa: string; en: string }) => (lang.value === "en" ? name.en || name.fa : name.fa || name.en);

const name = computed(() => nameOf(props.perfume.name));
const brand = computed(() => nameOf(props.perfume.brand));
const alt = computed(() => (lang.value === "en" ? props.perfume.image.alt.en : props.perfume.image.alt.fa) || name.value);
const notes = computed(() => new Intl.ListFormat(lang.value, { type: "unit", style: "short" }).format(props.perfume.notes[lang.value]));
const hasNotes = computed(() => props.perfume.notes[lang.value].length > 0);
const price = computed(() => {
  const amount = formatToman(props.perfume.fromPriceToman, lang.value);
  if (props.perfume.sizeMl === null) return t("shop.catalog.card.fromPrice", { price: amount });
  return t("shop.catalog.card.sizePrice", { size: formatToman(props.perfume.sizeMl, lang.value), price: amount });
});
</script>

<template>
  <article
    data-slot="shop-product"
    :data-unavailable="perfume.unavailable ? 'true' : undefined"
    class="bg-shop-surface border-shop-line rounded-shop-card relative flex flex-col gap-2 overflow-hidden border px-2 pt-2 pb-3 lg:gap-3 lg:rounded-3xl lg:px-3 lg:pt-3 lg:pb-4"
  >
    <div class="relative aspect-[149/132] overflow-hidden rounded-xl lg:aspect-[392/248] lg:rounded-shop-card">
      <NuxtImg
        :src="perfume.image.url"
        :alt="alt"
        :width="perfume.image.width"
        :height="perfume.image.height"
        :loading="priority ? 'eager' : 'lazy'"
        :fetchpriority="priority ? 'high' : undefined"
        sizes="(min-width: 1024px) 416px, 50vw"
        class="size-full object-cover"
        :class="perfume.unavailable ? 'opacity-50' : ''"
      />
    </div>
    <div class="flex flex-col gap-0.5 lg:gap-1">
      <p data-slot="shop-product-brand" class="text-shop-muted truncate text-[11px] font-medium lg:text-[13px]">{{ brand }}</p>
      <h2 class="text-sm font-semibold lg:text-lg" :class="perfume.unavailable ? 'text-shop-muted' : 'text-shop-ink'">
        <NuxtLink
          :to="routes.perfume(perfume.slug)"
          class="focus-visible:ring-shop-ring rounded-sm outline-none after:absolute after:inset-0 after:content-[''] focus-visible:ring-2"
        >
          {{ name }}
        </NuxtLink>
      </h2>
      <p v-if="hasNotes" data-slot="shop-product-notes" class="text-shop-muted hidden text-[13px] lg:block">{{ notes }}</p>
      <p
        data-slot="shop-product-price"
        class="text-xs font-medium lg:text-sm"
        :class="perfume.unavailable ? 'text-shop-destructive' : 'text-shop-ink'"
      >
        <template v-if="perfume.unavailable">{{ t("shop.catalog.card.unavailable") }}</template>
        <template v-else>{{ price }}</template>
      </p>
    </div>
  </article>
</template>
