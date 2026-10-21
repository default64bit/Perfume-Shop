<script setup lang="ts">
// The shop at `/shop` (Persian) and `/en/shop` (English): search, heading and the infinite product
// grid for the URL's state (shop-page spec). The state lives in the URL; this page only reads it,
// shows the first batch server-rendered and answers the grid's events. Filters, sort and the product
// dialog arrive in their own slices.
const { t } = useI18n();
const catalog = useShopCatalog();
useSeoMeta({ title: () => t("shop.catalog.page.title") });
useShopSeo();
</script>

<template>
  <div data-page="shop" class="px-shop-page mx-auto flex max-w-[calc(1312px+2*var(--spacing-shop-page))] flex-col gap-8 pt-3 pb-16 lg:gap-10">
    <ShopSearchBox :q="catalog.state.value.q" @search="catalog.search" />

    <div class="mx-auto flex w-full max-w-245 flex-col gap-6 lg:gap-8">
      <header class="flex flex-col gap-1 text-start lg:items-center lg:text-center">
        <p class="text-shop-muted text-[13px] font-medium">{{ t("shop.catalog.page.eyebrow") }}</p>
        <h1 class="text-shop-ink text-3xl font-semibold lg:text-5xl">{{ t("shop.catalog.page.heading") }}</h1>
      </header>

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
</template>
