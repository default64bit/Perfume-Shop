<script setup lang="ts">
import { IconLoader2, IconShoppingBag, IconStar, IconUser } from "@tabler/icons-vue";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// The Reviews card (Figma `Reviews` 76:428, empty state `171:11035`): the header shows the average
// (stars filled in proportion, one decimal in the locale's digits) and "N verified" from the perfume's
// `rating`, never from the loaded rows; below it the verified reviews, ten at a time with a "Show more
// reviews" button, or the empty state. Nothing about an author is shown but an initial. The viewer
// states (sign in, write, waiting) arrive through the `footer` slot in their own slice. The card sits
// inside the host's surface (the dialog or the page's panel) and draws no frame of its own.
const props = withDefaults(defineProps<{ slug: string; rating: { average: number | null; count: number }; headingTag?: "h2" | "h3" }>(), { headingTag: "h2" });
defineSlots<{ footer?: () => unknown }>();

const { t, locale } = useI18n();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const hasRating = computed(() => props.rating.count > 0 && props.rating.average !== null);
const reviews = usePerfumeReviews(
  toRef(props, "slug"),
  computed(() => props.rating.count > 0),
);

const digits = (value: number, fraction = 0) =>
  toLocaleDigits(new Intl.NumberFormat("en-US", { minimumFractionDigits: fraction, maximumFractionDigits: fraction, useGrouping: false }).format(value), lang.value).replace(".", lang.value === "fa" ? "٫" : ".");
const averageText = computed(() => (hasRating.value ? digits(props.rating.average!, 1) : ""));
const starsLabel = (value: number, fraction = 0) => t("shop.perfume.reviews.stars", { rating: digits(value, fraction) });

const isEmpty = computed(() => props.rating.count === 0 || (reviews.status.value === "ready" && reviews.items.value.length === 0));

// "N more reviews loaded" for assistive technology after "Show more reviews".
const announcement = ref("");
watch(reviews.pageCount, (now, before) => {
  if (before >= 1 && now > before) {
    const added = reviews.items.value.length - loadedBefore;
    if (added > 0) announcement.value = t("shop.perfume.reviews.moreLoaded", { count: digits(added) });
  }
});
let loadedBefore = 0;
function showMore() {
  loadedBefore = reviews.items.value.length;
  announcement.value = "";
  reviews.fetchNextPage();
}
function retryMore() {
  loadedBefore = reviews.items.value.length;
  reviews.fetchNextPage();
}
</script>

<template>
  <div data-slot="reviews" class="flex flex-col gap-4">
    <div class="flex items-center justify-between gap-3">
      <component :is="headingTag" data-slot="reviews-title" class="text-shop-ink text-lg font-semibold">{{ t("shop.perfume.reviews.title") }}</component>
      <div class="flex items-center gap-2">
        <RankingStars data-slot="reviews-stars" :value="hasRating ? rating.average! : 0" :label="hasRating ? starsLabel(rating.average!, 1) : t('shop.perfume.reviews.noRating')" />
        <template v-if="hasRating">
          <span data-slot="reviews-average" class="text-shop-ink text-base font-semibold">{{ averageText }}</span>
          <span data-slot="reviews-count" class="text-shop-muted text-[13px]">{{ t("shop.perfume.reviews.verified", { count: digits(rating.count) }) }}</span>
        </template>
        <span v-else data-slot="reviews-no-rating" class="text-shop-muted text-[13px]">{{ t("shop.perfume.reviews.noRating") }}</span>
      </div>
    </div>

    <div v-if="isEmpty" data-slot="reviews-empty" class="flex flex-col items-center gap-3 py-7 text-center">
      <span class="bg-shop-soft text-shop-ink grid size-24 place-items-center rounded-full" aria-hidden="true"><IconStar class="size-10" :stroke-width="1.25" /></span>
      <p class="text-shop-ink text-base font-medium">{{ t("shop.perfume.reviews.empty.title") }}</p>
      <p class="text-shop-muted max-w-xs text-sm">{{ t("shop.perfume.reviews.empty.body") }}</p>
    </div>

    <template v-else>
      <div v-if="reviews.status.value === 'loading'" data-slot="reviews-loading" role="status" class="flex animate-pulse flex-col gap-4 motion-reduce:animate-none" :aria-label="t('shop.perfume.reviews.loading')">
        <div v-for="n in 3" :key="n" class="flex gap-3" aria-hidden="true">
          <div class="bg-shop-soft size-9 shrink-0 rounded-full" />
          <div class="flex flex-1 flex-col gap-2">
            <div class="bg-shop-soft h-4 w-24 rounded-full" />
            <div class="bg-shop-soft h-4 w-3/4 rounded-full" />
          </div>
        </div>
      </div>

      <div v-else-if="reviews.status.value === 'error'" data-slot="reviews-error" role="alert" class="text-shop-muted flex flex-col items-start gap-2 text-sm">
        <p>{{ t("shop.perfume.reviews.error") }}</p>
        <button type="button" class="text-shop-ink focus-visible:ring-shop-ring rounded-md font-medium underline underline-offset-4 outline-none focus-visible:ring-2" @click="reviews.retry()">{{ t("shop.perfume.reviews.retry") }}</button>
      </div>

      <ul v-else data-slot="reviews-list" class="flex flex-col gap-4">
        <li v-for="item in reviews.items.value" :key="item.id" data-slot="review" class="flex items-start gap-3">
          <span data-slot="review-avatar" aria-hidden="true" class="bg-shop-soft text-shop-ink grid size-9 shrink-0 place-items-center overflow-hidden rounded-full text-[13px] font-medium">
            <template v-if="item.authorInitial">{{ item.authorInitial }}</template>
            <IconUser v-else class="text-shop-muted size-4" />
          </span>
          <div class="flex min-w-0 flex-1 flex-col gap-1.5">
            <div class="flex items-center justify-between gap-2">
              <RankingStars data-slot="review-stars" :value="item.ranking" :label="starsLabel(item.ranking)" />
              <span v-if="item.buyer" data-slot="review-buyer" class="bg-shop-soft text-shop-ink inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium">
                <IconShoppingBag aria-hidden="true" class="size-3" />{{ t("shop.perfume.reviews.buyer") }}
              </span>
            </div>
            <p data-slot="review-body" class="text-shop-ink text-sm leading-5 wrap-break-word whitespace-pre-line">{{ item.body }}</p>
          </div>
        </li>
      </ul>

      <div v-if="reviews.status.value === 'ready'" class="flex flex-col items-start gap-2">
        <div v-if="reviews.nextPageError.value" data-slot="reviews-more-error" role="alert" class="text-shop-muted flex items-center gap-3 text-sm">
          <p>{{ t("shop.perfume.reviews.moreError") }}</p>
          <button type="button" class="text-shop-ink focus-visible:ring-shop-ring rounded-md font-medium underline underline-offset-4 outline-none focus-visible:ring-2" @click="retryMore">{{ t("shop.perfume.reviews.retry") }}</button>
        </div>
        <button
          v-else-if="reviews.hasNextPage.value"
          data-slot="reviews-more"
          type="button"
          :disabled="reviews.isFetchingNextPage.value"
          class="border-shop-line text-shop-ink hover:bg-shop-soft focus-visible:ring-shop-ring ring-offset-shop-bg rounded-shop-pill inline-flex h-10.25 items-center gap-2 border px-5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-60"
          @click="showMore"
        >
          <IconLoader2 v-if="reviews.isFetchingNextPage.value" aria-hidden="true" class="size-4 animate-spin motion-reduce:animate-none" />
          {{ t("shop.perfume.reviews.more") }}
        </button>
      </div>
    </template>

    <p data-slot="reviews-live" role="status" class="sr-only">{{ announcement }}</p>
    <div v-if="$slots.footer" data-slot="reviews-footer"><slot name="footer" /></div>
  </div>
</template>
