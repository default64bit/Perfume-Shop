<script setup lang="ts">
import { useQuery, useQueryClient } from "@tanstack/vue-query";
import { POPULAR_LIMIT, POPULAR_TABS, tabFilter, type PopularItems, type PopularTab } from "~~/shared/schemas/popular";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";

// Landing Popular section (landing spec): four single-select tabs over the Popular ranking, a bento
// grid with rank 1 as the large card, and a "View all popular" link carrying the active tab's filter.
// The Women tab arrives with the feed (server-rendered); the others load on selection, are cached
// and are prefetched when a tab is hovered or focused. A failed feed section falls back to a request.
const props = defineProps<{ initial: PopularItems | null }>();

const { t, locale } = useI18n();
const routes = useShopRoutes();
const queryClient = useQueryClient();
const dir = computed(() => (locale.value === "en" ? "ltr" : "rtl"));

const active = ref<PopularTab>("women");
const fetchTab = (tab: PopularTab) =>
  $fetch<PopularItems>("/api/v1/catalog/popular", { query: tabFilter(tab), headers: { accept: "application/json" } });

const query = useQuery({
  queryKey: computed(() => ["landing-popular", active.value] as const),
  queryFn: () => fetchTab(active.value),
  initialData: () => (active.value === "women" ? (props.initial ?? undefined) : undefined),
  staleTime: 60_000,
  retry: false,
  refetchOnWindowFocus: false,
});

const prefetch = (tab: PopularTab) =>
  queryClient.prefetchQuery({ queryKey: ["landing-popular", tab], queryFn: () => fetchTab(tab), staleTime: 60_000 });

const perfumes = computed(() => query.data.value?.items ?? []);
const isLoading = computed(() => query.isPending.value && !query.isError.value);
const { isFavorite, toggle } = useFavorites(computed(() => perfumes.value.map((perfume) => perfume.id)));
const viewAllHref = computed(() => routes.shopPopular(tabFilter(active.value)));
</script>

<template>
  <section class="mx-auto max-w-7xl px-4 py-16 md:px-10" aria-labelledby="landing-popular-title">
    <header class="text-center">
      <p class="text-shop-muted text-xs">{{ t("landing.popular.eyebrow") }}</p>
      <h2 id="landing-popular-title" class="mt-2 text-3xl font-semibold text-balance md:text-4xl">{{ t("landing.popular.title") }}</h2>
    </header>

    <Tabs v-model="active" :dir="dir" class="mt-8 gap-6">
      <TabsList :aria-label="t('landing.popular.tabsLabel')" class="mx-auto h-auto bg-transparent p-0 gap-2">
        <TabsTrigger
          v-for="tab in POPULAR_TABS"
          :key="tab"
          :value="tab"
          class="rounded-shop-pill text-shop-ink data-[state=active]:bg-shop-inverse data-[state=active]:text-shop-inverse-ink h-9 flex-none px-4 data-[state=active]:shadow-none"
          @pointerenter="prefetch(tab)"
          @focus="prefetch(tab)"
        >
          {{ t(`landing.popular.${tab}`) }}
        </TabsTrigger>
      </TabsList>

      <TabsContent v-for="tab in POPULAR_TABS" :key="tab" :value="tab">
        <div v-if="isLoading" role="status" :aria-label="t('landing.popular.loading')" class="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-[1fr_1.5fr_1fr_1fr]">
          <div
            v-for="n in POPULAR_LIMIT"
            :key="n"
            data-slot="popular-skeleton"
            class="bg-shop-surface rounded-shop-card min-h-52 animate-pulse motion-reduce:animate-none"
            :class="n === 1 ? 'col-span-2 min-h-72 md:row-span-2 lg:col-span-1 lg:col-start-2' : ''"
          />
        </div>
        <div v-else-if="query.isError.value" class="flex min-h-52 flex-col items-center justify-center gap-4 text-sm">
          <p data-slot="popular-error" role="status">{{ t("landing.popular.error") }}</p>
          <button
            data-slot="popular-retry"
            type="button"
            class="bg-shop-inverse text-shop-inverse-ink rounded-shop-pill h-10.25 px-5 font-medium"
            @click="query.refetch()"
          >
            {{ t("landing.popular.retry") }}
          </button>
        </div>
        <p v-else-if="perfumes.length === 0" data-slot="popular-empty" class="text-shop-muted flex min-h-52 items-center justify-center text-sm">
          {{ t("landing.popular.empty") }}
        </p>
        <div v-else class="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-[1fr_1.5fr_1fr_1fr]">
          <PopularCard
            v-for="(perfume, index) in perfumes"
            :key="perfume.slug"
            :perfume="perfume"
            :large="index === 0"
            :favorited="isFavorite(perfume.id)"
            @toggle="toggle(perfume.id)"
          />
        </div>
      </TabsContent>
    </Tabs>

    <div class="mt-8 text-center">
      <NuxtLink
        data-slot="popular-view-all"
        :to="viewAllHref"
        class="border-shop-line text-shop-ink hover:bg-shop-soft focus-visible:ring-shop-ring rounded-shop-pill inline-flex h-10.25 items-center border px-6 text-sm font-medium outline-none focus-visible:ring-2"
      >
        {{ t("landing.popular.viewAll") }}
      </NuxtLink>
    </div>
  </section>
</template>
