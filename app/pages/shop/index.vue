<script setup lang="ts">
const { t } = useI18n()
const route = useRoute()
const localePath = useLocalePath()

useSeoMeta({ title: () => t('nav.shop') })

const q = computed(() => String(route.query.q ?? ''))
const category = computed(() => String(route.query.category ?? ''))
const availability = ref<'all' | 'available' | 'unavailable'>('all')
const priceMin = ref<number | undefined>()
const priceMax = ref<number | undefined>()
const sort = ref('newest')

const { data, refresh } = await useFetch('/api/v1/products', {
  query: computed(() => ({
    q: q.value || undefined,
    category: category.value || undefined,
    availability: availability.value,
    min: priceMin.value,
    max: priceMax.value,
    sort: sort.value,
  })),
  watch: [q, category, availability, priceMin, priceMax, sort],
})

const items = computed(() => data.value?.items ?? [])

watch([availability, priceMin, priceMax, sort], () => refresh())
</script>

<template>
  <div class="mx-auto max-w-6xl px-4 py-8 md:px-6">
    <h1 class="text-2xl font-semibold">{{ t('nav.shop') }}</h1>

    <div class="mt-6 flex flex-wrap gap-2">
      <FilterChip label="All" :selected="availability === 'all'" @click="availability = 'all'" />
      <FilterChip label="Available" :selected="availability === 'available'" @click="availability = 'available'" />
      <FilterChip :label="t('product.unavailable')" :selected="availability === 'unavailable'" @click="availability = 'unavailable'" />
    </div>

    <div class="mt-4 grid gap-3 sm:grid-cols-3">
      <Input v-model.number="priceMin" type="number" placeholder="Min price" />
      <Input v-model.number="priceMax" type="number" placeholder="Max price" />
      <select v-model="sort" class="h-11 rounded-md border border-input bg-card px-3 text-sm">
        <option value="newest">Newest</option>
        <option value="oldest">Oldest</option>
        <option value="cheapest">Cheapest</option>
        <option value="expensive">Most expensive</option>
        <option value="seller">Most seller</option>
        <option value="suggested">Suggested</option>
      </select>
    </div>

    <EmptyState
      v-if="items.length === 0"
      class="mt-10"
      :title="t('empty.products')"
      :description="t('empty.productsBody')"
    />

    <div v-else class="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <ProductCard
        v-for="item in items"
        :key="item.slug"
        :slug="item.slug"
        :name-fa="item.nameFa"
        :name-en="item.nameEn"
        :brand="item.brand"
        :unavailable="item.unavailable"
        :price-label="`${(item.prices?.[50] ?? 0).toLocaleString()} Toman`"
        :image-url="item.imageUrl"
      />
    </div>

    <p class="mt-6 text-xs text-muted-foreground">
      <NuxtLink :to="localePath('/shop?category=popular')" class="underline">Popular</NuxtLink>
    </p>
  </div>
</template>
