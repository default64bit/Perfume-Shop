<script setup lang="ts">
// The shop at `/shop` (Persian) and `/en/shop` (English): search, heading and the infinite product
// grid for the URL's state (shop-page spec). The state lives in the URL; this page only reads it,
// shows the first batch server-rendered and answers the grid's and the controls' events. The mobile
// drawer, sort sheet and active-filter chips (below `lg`) answer the same filter events as the rail;
// the product dialog arrives in its own slice.
const { t } = useI18n();
const catalog = useShopCatalog();
const filters = useShopFilters();
const filterOptions = useShopFilterOptions();
const heading = useShopHeading(filters.state, filterOptions.options);
useSeoMeta({ title: () => t("shop.catalog.page.title") });
useShopSeo();
</script>

<template>
  <div data-page="shop" class="px-shop-page mx-auto flex max-w-[calc(1312px+2*var(--spacing-shop-page))] flex-col gap-4 pt-3 pb-10">
    <ShopSearchBox :q="catalog.state.value.q" @search="catalog.search" />

    <div class="flex flex-col gap-8 lg:flex-row lg:items-start">
      <!-- The rail stays in view while the grid scrolls; it scrolls inside itself when taller than the window. -->
      <div class="hidden lg:sticky lg:top-30 lg:block lg:max-h-[calc(100dvh-7rem)] lg:shrink-0 lg:overflow-y-auto lg:rounded-shop-panel">
        <ShopFilterRail
          :state="filters.state.value"
          :options="filterOptions.options.value"
          :status="filterOptions.status.value"
          :has-filters="catalog.hasFilters.value"
          @toggle="filters.toggle"
          @available="filters.setAvailable"
          @price="filters.setPrice"
          @clear="catalog.clearFilters"
          @retry="filterOptions.retry"
        />
      </div>

      <div data-slot="shop-results" class="scroll-mt-24 mx-auto flex w-full max-w-245 min-w-0 flex-1 flex-col gap-6 lg:gap-8">
        <header class="flex flex-col gap-1 text-start lg:items-center lg:text-center">
          <p class="text-shop-muted text-[13px] font-medium">{{ t("shop.catalog.page.eyebrow") }}</p>
          <h1 tabindex="-1" class="text-shop-ink text-3xl font-semibold outline-none lg:text-5xl"><TypewriterText :text="heading" /></h1>
        </header>

        <div class="hidden lg:block">
          <ShopSortControl :sort="filters.state.value.sort" @change="filters.setSort" />
        </div>

        <div class="flex flex-col gap-3 lg:hidden">
          <div data-slot="shop-toolbar" class="flex items-center gap-2">
            <ShopFilterDrawer
              :state="filters.state.value"
              :options="filterOptions.options.value"
              :status="filterOptions.status.value"
              :has-filters="catalog.hasFilters.value"
              @toggle="filters.toggle"
              @available="filters.setAvailable"
              @price="filters.setPrice"
              @clear="catalog.clearFilters"
              @retry="filterOptions.retry"
            />
            <ShopSortSheet :sort="filters.state.value.sort" @change="filters.setSort" />
          </div>
          <ShopActiveFilters
            :state="filters.state.value"
            :options="filterOptions.options.value"
            @remove="filters.toggle"
            @remove-price="filters.clearPrice"
            @remove-available="filters.setAvailable(false)"
            @clear="catalog.clearFilters"
          />
        </div>

        <ShopPromotionNotice v-if="catalog.promotionNotice.value" @dismiss="catalog.promotionNotice.value = false" />
        <ShopPromotionChip v-if="catalog.promotion.value" :title="catalog.promotion.value.title" @remove="catalog.clearPromotion" />

        <ShopProductGrid
          :items="catalog.items.value"
          :status="catalog.status.value"
          :has-next-page="catalog.hasNextPage.value"
          :is-fetching-next-page="catalog.isFetchingNextPage.value"
          :next-page-error="catalog.nextPageError.value"
          :has-filters="catalog.hasFilters.value"
          :has-query="catalog.hasQuery.value"
          :announcement="catalog.announcement.value"
          @retry="catalog.retry"
          @retry-more="catalog.retryNextPage"
          @load-more="catalog.fetchNextPage"
          @clear-filters="catalog.clearFilters"
          @clear-search="catalog.clearSearch"
        />
      </div>
    </div>
  </div>
</template>
