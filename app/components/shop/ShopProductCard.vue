<script setup lang="ts">
import type { ShopPerfumeCard } from "~~/shared/schemas/catalog-list";
import { IconHeart } from "@tabler/icons-vue";
import { formatToman } from "~~/shared/utils/mega-menu";
import { isPlainPrimaryClick } from "~~/shared/utils/perfume-dialog";
import ShopPriceRow from "~/components/shop/ShopPriceRow.vue";

// One shop grid card (Figma `Shop product` 61:87): below `lg` the compact card (149 x 132 photo, no
// notes line), from `lg` the desktop card (392 x 248 photo with the notes line). It is one component
// with responsive classes, so the markup never differs between the server and the client. The name
// is the card's link (stretched over the whole card), so the accessible name is the perfume's name
// and the dialog opener intercepts a plain primary click on it: from `lg` it opens the product dialog,
// below `lg` (and for any modified click, which the browser handles itself) the link navigates to
// the dedicated page. The favorite heart sits above the stretched link and reports its toggle to the
// grid, which owns the favorites state (filled when favorited).
const props = defineProps<{ perfume: ShopPerfumeCard; priority?: boolean; favorited?: boolean }>();
defineEmits<{ toggle: [] }>();

const { t, locale } = useI18n();
const routes = useShopRoutes();
const router = useRouter();
const perfumeDialog = usePerfumeDialog();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const nameOf = (name: { fa: string; en: string }) => (lang.value === "en" ? name.en || name.fa : name.fa || name.en);

const name = computed(() => nameOf(props.perfume.name));
const href = computed(() => routes.perfume(props.perfume.slug));

function openPerfume(event: MouseEvent) {
  // Ctrl, Cmd, Shift, Alt and non-primary clicks keep the link's own behavior (new tab or window).
  if (!isPlainPrimaryClick(event)) return;
  event.preventDefault();
  if (!perfumeDialog.open(props.perfume.slug, { opener: props.perfume.slug })) void router.push(href.value);
}
const brand = computed(() => nameOf(props.perfume.brand));
const alt = computed(() => (lang.value === "en" ? props.perfume.image.alt.en : props.perfume.image.alt.fa) || name.value);
const notes = computed(() => new Intl.ListFormat(lang.value, { type: "unit", style: "short" }).format(props.perfume.notes[lang.value]));
const hasNotes = computed(() => props.perfume.notes[lang.value].length > 0);
const promoted = computed(() => props.perfume.promotionPercentage != null && props.perfume.listFromPriceToman !== props.perfume.fromPriceToman);
const price = computed(() => {
  const amount = formatToman(props.perfume.fromPriceToman, lang.value);
  if (props.perfume.sizeMl === null) return t("shop.catalog.card.fromPrice", { price: amount });
  return t("shop.catalog.card.sizePrice", { size: formatToman(props.perfume.sizeMl, lang.value), price: amount });
});
const lead = computed(() => {
  if (props.perfume.sizeMl === null) return t("shop.catalog.card.from");
  return t("shop.catalog.card.sizeLead", { size: formatToman(props.perfume.sizeMl, lang.value) });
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
        <a
          :href="href"
          :data-perfume-opener="perfume.slug"
          class="focus-visible:ring-shop-ring rounded-sm outline-none after:absolute after:inset-0 after:content-[''] focus-visible:ring-2"
          @click="openPerfume"
        >
          {{ name }}
        </a>
      </h2>
      <p v-if="hasNotes" data-slot="shop-product-notes" class="text-shop-muted hidden text-[13px] lg:block">{{ notes }}</p>
      <p
        data-slot="shop-product-price"
        class="text-xs font-medium lg:text-sm"
        :class="perfume.unavailable ? 'text-shop-destructive' : 'text-shop-ink'"
      >
        <template v-if="perfume.unavailable">{{ t("shop.catalog.card.unavailable") }}</template>
        <span v-else-if="promoted" class="inline-flex flex-wrap items-baseline gap-x-1.5">
          <span>{{ lead }}</span>
          <ShopPriceRow :unit-toman="perfume.fromPriceToman" :list-toman="perfume.listFromPriceToman" :percentage="perfume.promotionPercentage" with-currency />
        </span>
        <template v-else>{{ price }}</template>
      </p>
    </div>
    <button
      data-slot="favorite"
      type="button"
      :aria-pressed="favorited ? 'true' : 'false'"
      :aria-label="t('shop.catalog.card.favorite', { name })"
      class="bg-shop-surface/90 text-shop-ink rounded-shop-pill focus-visible:ring-shop-ring absolute end-4 top-4 z-10 grid size-8 cursor-pointer place-items-center outline-none focus-visible:ring-2 lg:end-6 lg:top-6 lg:size-9"
      @click="$emit('toggle')"
    >
      <IconHeart aria-hidden="true" class="size-4 lg:size-5" :class="favorited ? 'fill-current' : ''" />
    </button>
  </article>
</template>
