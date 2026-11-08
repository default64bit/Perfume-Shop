<script setup lang="ts">
import type { ShopPerfumeCard } from "~~/shared/schemas/catalog-list";
import { IconArrowUpRight, IconHeart, IconStar, IconStarFilled } from "@tabler/icons-vue";
import { formatToman } from "~~/shared/utils/mega-menu";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { isPlainPrimaryClick } from "~~/shared/utils/perfume-dialog";

// One shop grid card (Figma `Shop product` 61:87, restyled): a square photo so the whole bottle shows,
// then brand, name, note chips, the rating and the price row. Every text row has a fixed height (the
// name is clamped to two lines, the chips to one row) and the price row sits at the bottom, so every
// card in the grid is the same height. One component with responsive classes (compact below `lg`), so
// the markup never differs between the server and the client. The name is the card's link (stretched
// over the whole card), so the accessible name is the perfume's name and the dialog opener intercepts
// a plain primary click on it: from `lg` it opens the product dialog, below `lg` (and for any modified
// click, which the browser handles itself) the link navigates to the dedicated page. The arrow chip at
// the price row's end is decorative: it signals the card is clickable and the click falls through to
// the link. The favorite heart sits above the stretched link and reports its toggle to the grid, which
// owns the favorites state (filled when favorited).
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
const notes = computed(() => props.perfume.notes[lang.value]);
const promoted = computed(() => props.perfume.promotionPercentage != null && props.perfume.listFromPriceToman !== props.perfume.fromPriceToman);
const amount = computed(() => t("shop.price.amount", { price: formatToman(props.perfume.fromPriceToman, lang.value) }));
const lead = computed(() => {
  if (props.perfume.sizeMl === null) return t("shop.catalog.card.from");
  return t("shop.catalog.card.sizeLead", { size: formatToman(props.perfume.sizeMl, lang.value) });
});
const percentage = computed(() => toLocaleDigits(String(props.perfume.promotionPercentage), lang.value));

const hasRating = computed(() => props.perfume.rating.count > 0 && props.perfume.rating.average !== null);
const averageText = computed(() =>
  hasRating.value ? toLocaleDigits((Math.round(props.perfume.rating.average! * 10) / 10).toFixed(1), lang.value).replace(".", lang.value === "fa" ? "٫" : ".") : "",
);
const countText = computed(() => toLocaleDigits(String(props.perfume.rating.count), lang.value));
</script>

<template>
  <article
    data-slot="shop-product"
    :data-unavailable="perfume.unavailable ? 'true' : undefined"
    class="group @container bg-shop-surface border-shop-line rounded-shop-card relative flex h-full flex-col gap-2 overflow-hidden border px-2 pt-2 pb-3 lg:gap-3 lg:rounded-3xl lg:px-3 lg:pt-3 lg:pb-4"
  >
    <div class="bg-shop-soft lg:rounded-shop-card relative aspect-square overflow-hidden rounded-xl">
      <NuxtImg
        :src="perfume.image.url"
        :alt="alt"
        :width="perfume.image.width"
        :height="perfume.image.height"
        :loading="priority ? 'eager' : 'lazy'"
        :fetchpriority="priority ? 'high' : undefined"
        sizes="(min-width: 1024px) 416px, 50vw"
        class="size-full object-cover transition-transform duration-300 motion-safe:group-hover:scale-[1.03]"
        :class="perfume.unavailable ? 'opacity-50' : ''"
      />
    </div>
    <div class="flex flex-1 flex-col gap-1.5 lg:gap-2">
      <div class="flex flex-col gap-0.5">
        <p data-slot="shop-product-brand" class="text-shop-muted truncate text-[11px] leading-4 font-medium lg:text-[13px] lg:leading-5">{{ brand }}</p>
        <h2
          data-slot="shop-product-name"
          class="line-clamp-2 min-h-10 text-sm leading-5 font-semibold lg:min-h-12 lg:text-lg lg:leading-6"
          :class="perfume.unavailable ? 'text-shop-muted' : 'text-shop-ink'"
        >
          <a
            :href="href"
            :title="name"
            :data-perfume-opener="perfume.slug"
            class="focus-visible:ring-shop-ring rounded-sm outline-none after:absolute after:inset-0 after:content-[''] focus-visible:ring-2"
            @click="openPerfume"
          >
            {{ name }}
          </a>
        </h2>
      </div>
      <div class="h-5 overflow-hidden lg:h-6">
        <ul v-if="notes.length" data-slot="shop-product-notes" class="flex min-w-0 gap-1">
          <li
            v-for="note in notes"
            :key="note"
            data-slot="shop-product-note"
            class="bg-shop-soft border-shop-line text-shop-muted rounded-shop-pill min-w-0 truncate border px-2 text-[11px] leading-[18px] lg:px-2.5 lg:text-xs lg:leading-[22px]"
          >
            {{ note }}
          </li>
        </ul>
      </div>
      <p data-slot="shop-product-rating" class="flex h-4 items-center gap-1 text-[11px] lg:h-5 lg:text-[13px]">
        <template v-if="hasRating">
          <IconStarFilled aria-hidden="true" class="text-shop-ink size-3.5 shrink-0 lg:size-4" />
          <span class="sr-only">{{ t("shop.perfume.reviews.stars", { rating: averageText }) }}, {{ t("shop.perfume.reviews.verified", { count: countText }) }}</span>
          <span aria-hidden="true" class="text-shop-ink font-semibold tabular-nums">{{ averageText }}</span>
          <span aria-hidden="true" class="text-shop-muted tabular-nums">({{ countText }})</span>
        </template>
        <template v-else>
          <IconStar aria-hidden="true" class="text-shop-muted size-3.5 shrink-0 lg:size-4" :stroke-width="1.5" />
          <span class="text-shop-muted">{{ t("shop.perfume.reviews.noRating") }}</span>
        </template>
      </p>
      <div class="mt-auto flex items-end justify-between gap-2 pt-1">
        <div data-slot="shop-product-price" class="flex min-w-0 flex-col" :class="perfume.unavailable ? 'text-shop-destructive' : 'text-shop-ink'">
          <p class="text-shop-muted flex h-4 items-center gap-1.5 overflow-hidden text-[11px] whitespace-nowrap lg:h-5 lg:text-xs">
            <template v-if="!perfume.unavailable">
              <span>{{ lead }}</span>
              <template v-if="promoted">
                <span data-slot="list-price" class="line-through tabular-nums">{{ formatToman(perfume.listFromPriceToman, lang) }}</span>
                <bdi dir="ltr" data-slot="promotion-pill" class="bg-shop-tint-rose text-shop-destructive rounded-shop-pill px-1.5 text-[10px] leading-4 font-medium lg:text-[11px]">-{{ percentage }}%</bdi>
              </template>
            </template>
          </p>
          <p class="text-sm leading-6 font-bold tabular-nums @[13rem]:text-base @[16rem]:text-lg @[16rem]:leading-7 @[18rem]:text-xl">
            {{ perfume.unavailable ? t("shop.catalog.card.unavailable") : amount }}
          </p>
        </div>
        <span
          data-slot="shop-product-open"
          aria-hidden="true"
          class="bg-shop-inverse text-shop-inverse-ink rounded-shop-pill grid size-7 shrink-0 place-items-center transition-opacity group-hover:opacity-90 lg:size-9"
        >
          <IconArrowUpRight class="size-4 rtl:-scale-x-100 lg:size-5" />
        </span>
      </div>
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
