<script setup lang="ts">
import { IconLoader2, IconSearch } from "@tabler/icons-vue";
import { useIntersectionObserver } from "@vueuse/core";
import type { ShopPerfumeCard } from "~~/shared/schemas/catalog-list";

// The shop results (shop-page spec "Product grid loading, error and end states"): skeletons on the
// first load, an error with Retry, the empty state, the product grid and, below it, the loading
// row, a failed-batch row, the end-of-results row and an always-available Load more button. It is
// presentational: the page owns the query and answers the events. Further batches are requested
// when a sentinel after the last card comes within 400 px of the viewport; Load more covers
// keyboards and browsers without IntersectionObserver.
const props = defineProps<{
  items: ShopPerfumeCard[];
  /** The first request: pending, failed, or settled. */
  status: "loading" | "error" | "ready";
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  /** The latest request for a further batch failed (the loaded cards stay). */
  nextPageError: boolean;
  hasFilters: boolean;
  hasQuery: boolean;
  /** Text for the polite live region (for example "24 more perfumes loaded"). */
  announcement: string;
}>();
const emit = defineEmits<{
  retry: [];
  retryMore: [];
  loadMore: [];
  clearFilters: [];
  clearSearch: [];
}>();

const { t } = useI18n();
const SKELETON_COUNT = 6;
/** The first cards sit above the fold: their images load eagerly (the largest one is the page's LCP). */
const PRIORITY_CARDS = 2;

// Hearts: one lookup per loaded batch (never the whole grid), merged into one set.
const { isFavorite, toggle } = useFavorites(
  computed(() => props.items.map((item) => item.id)),
);

const sentinel = ref<HTMLElement | null>(null);
// The observer's last report is only valid for the results it saw: it is stored with the `items`
// array it was made for, so the moment the results change (a batch arrived, or a new search or filter
// replaced them) the old report stops counting, with no window where it could trigger a request.
const reportedFor = shallowRef<ShopPerfumeCard[] | null>(null);
const near = computed(() => reportedFor.value === props.items);
const { pause, resume } = useIntersectionObserver(
  sentinel,
  (entries) => {
    reportedFor.value = entries.some((entry) => entry.isIntersecting)
      ? props.items
      : null;
  },
  { rootMargin: "400px" },
);
// Observing again makes the browser report the sentinel's current position for the new results: it
// either asks for the next batch (a tall viewport still has room) or confirms it is far away.
watch(
  () => props.items,
  () => {
    pause();
    resume();
  },
  { flush: "post" },
);
// A batch is requested whenever the sentinel is near, one is available and none is in flight.
const canLoadMore = computed(
  () => props.hasNextPage && !props.isFetchingNextPage && !props.nextPageError,
);
watchEffect(() => {
  if (near.value && canLoadMore.value) emit("loadMore");
});
</script>

<template>
  <div>
    <p data-slot="shop-live" class="sr-only" role="status" aria-live="polite">
      {{ announcement }}
    </p>

    <template v-if="status === 'loading'">
      <p class="sr-only" role="status">{{ t("shop.catalog.list.loading") }}</p>
      <ul
        data-slot="shop-grid"
        aria-busy="true"
        class="grid grid-cols-2 md:grid-cols-3 gap-3 lg:gap-8"
      >
        <li v-for="index in SKELETON_COUNT" :key="index">
          <ShopProductCardSkeleton />
        </li>
      </ul>
    </template>

    <div
      v-else-if="status === 'error'"
      data-slot="shop-error"
      class="flex flex-col items-center gap-4 px-4 py-16 text-center"
    >
      <p class="text-shop-ink text-sm">{{ t("shop.catalog.list.error") }}</p>
      <ShopButton data-slot="shop-retry" @click="emit('retry')">{{
        t("shop.catalog.list.retry")
      }}</ShopButton>
    </div>

    <EmptyState
      v-else-if="items.length === 0"
      :title="t('shop.catalog.empty.title')"
      :description="t('shop.catalog.empty.body')"
    >
      <template #icon><IconSearch class="size-10" /></template>
      <template v-if="hasFilters || hasQuery" #actions>
        <ShopButton
          v-if="hasFilters"
          data-slot="shop-clear-filters"
          class="border-shop-line bg-shop-surface text-shop-ink border"
          @click="emit('clearFilters')"
        >
          {{ t("shop.catalog.empty.clearFilters") }}
        </ShopButton>
        <ShopButton
          v-if="hasQuery"
          data-slot="shop-clear-search"
          class="border-shop-line bg-shop-surface text-shop-ink border"
          @click="emit('clearSearch')"
        >
          {{ t("shop.catalog.empty.clearSearch") }}
        </ShopButton>
      </template>
    </EmptyState>

    <template v-else>
      <ul
        data-slot="shop-grid"
        :aria-label="t('shop.catalog.list.label')"
        :aria-busy="isFetchingNextPage ? 'true' : 'false'"
        class="grid grid-cols-2 md:grid-cols-3 gap-3 lg:gap-8"
      >
        <li v-for="(perfume, index) in items" :key="perfume.id">
          <ShopProductCard
            :perfume="perfume"
            :priority="index < PRIORITY_CARDS"
            :favorited="isFavorite(perfume.id)"
            @toggle="toggle(perfume.id)"
          />
        </li>
      </ul>

      <div ref="sentinel" aria-hidden="true" />

      <div
        class="flex min-h-24 flex-col items-center justify-center gap-3 py-8 text-center"
      >
        <p
          v-if="isFetchingNextPage"
          data-slot="shop-loading-more"
          role="status"
          class="text-shop-muted flex items-center gap-2 text-sm"
        >
          <IconLoader2
            aria-hidden="true"
            class="size-4 animate-spin motion-reduce:animate-none"
          />
          {{ t("shop.catalog.list.loadingMore") }}
        </p>
        <div
          v-else-if="nextPageError"
          data-slot="shop-more-error"
          class="flex flex-col items-center gap-3"
        >
          <p class="text-shop-ink text-sm">
            {{ t("shop.catalog.list.moreError") }}
          </p>
          <ShopButton data-slot="shop-more-retry" @click="emit('retryMore')">{{
            t("shop.catalog.list.retry")
          }}</ShopButton>
        </div>
        <ShopButton
          v-else-if="hasNextPage"
          data-slot="shop-load-more"
          class="border-shop-line bg-shop-surface text-shop-ink border"
          @click="emit('loadMore')"
        >
          {{ t("shop.catalog.list.loadMore") }}
        </ShopButton>
        <p v-else data-slot="shop-end" class="text-shop-muted text-sm">
          {{ t("shop.catalog.list.end") }}
        </p>
      </div>
    </template>
  </div>
</template>
