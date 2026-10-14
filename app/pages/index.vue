<script setup lang="ts">
/** Landing composition — Figma 9:2 */
const { t } = useI18n()
const localePath = useLocalePath()

useSeoMeta({
  title: () => t('brand'),
  description: () => t('landing.heroBody'),
})

const category = ref<'women' | 'men' | 'cold' | 'warm'>('women')
const searchQuery = ref('')

const { data: heroData } = await useFetch('/api/v1/products', {
  query: { sort: 'newest', limit: 8 },
})

const { data: popularData, pending: popularPending } = await useFetch('/api/v1/products', {
  query: computed(() => ({
    category: category.value,
    sort: 'suggested',
  })),
  watch: [category],
})

const heroItems = computed(() =>
  (heroData.value?.items ?? popularData.value?.items ?? []).slice(0, 8).map((item: any) => ({
    slug: item.slug,
    nameFa: item.nameFa,
    nameEn: item.nameEn,
    imageUrl: item.imageUrl,
    priceLabel: item.prices?.[50]
      ? t('landing.fromPrice', { price: Number(item.prices[50]).toLocaleString() })
      : undefined,
  })),
)

const popular = computed(() =>
  (popularData.value?.items ?? []).map((item: any) => ({
    slug: item.slug,
    nameFa: item.nameFa,
    nameEn: item.nameEn,
    brand: item.brand,
    unavailable: item.unavailable,
    priceLabel: `${(item.prices?.[50] ?? 0).toLocaleString()} Toman`,
    imageUrl: item.imageUrl,
  })),
)

const filters = ['women', 'men', 'cold', 'warm'] as const

const notes = [
  { key: 'lemon', labelKey: 'lemon' },
  { key: 'mint', labelKey: 'mint' },
  { key: 'rose', labelKey: 'rose' },
  { key: 'oud', labelKey: 'oud' },
  { key: 'bergamot', labelKey: 'bergamot' },
  { key: 'vanilla', labelKey: 'vanilla' },
  { key: 'cedar', labelKey: 'cedar' },
  { key: 'musk', labelKey: 'musk' },
]

function onSearch() {
  const q = searchQuery.value.trim()
  navigateTo(localePath(q ? `/shop?q=${encodeURIComponent(q)}` : '/shop'))
}
</script>

<template>
  <div>
    <ShopLandingHero :items="heroItems" />

    <section class="mx-auto max-w-3xl px-4 py-8 md:px-6 md:py-10">
      <form @submit.prevent="onSearch">
        <ShopSearchField v-model="searchQuery" :placeholder="t('search.placeholder')" />
      </form>
    </section>

    <section class="mx-auto max-w-6xl px-4 py-10 md:px-6 md:py-14">
      <div class="mx-auto mb-8 max-w-xl text-center">
        <p class="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {{ t('landing.popularEyebrow') }}
        </p>
        <h2 class="mt-2 text-2xl font-semibold md:text-3xl">
          {{ t('landing.popular') }}
        </h2>
      </div>

      <div class="mb-8 flex flex-wrap justify-center gap-2">
        <Button
          v-for="f in filters"
          :key="f"
          type="button"
          size="sm"
          :variant="category === f ? 'default' : 'outline'"
          class="rounded-full"
          @click="category = f"
        >
          {{ t(`categories.${f}`) }}
        </Button>
      </div>

      <ShopEmptyState
        v-if="!popularPending && popular.length === 0"
        :title="t('empty.products')"
        :description="t('empty.productsBody')"
      />
      <div
        v-else
        class="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4"
      >
        <ShopProductCard
          v-for="(item, index) in popular"
          :key="item.slug"
          v-bind="item"
          :size="index === 0 ? 'featured' : 'card'"
          :class="index === 0 ? 'col-span-2 row-span-2' : ''"
        />
      </div>
    </section>

    <section class="bg-muted/40 py-12 md:py-16">
      <div class="mx-auto max-w-6xl px-4 md:px-6">
        <h2 class="mb-8 text-center text-2xl font-semibold md:text-3xl">
          {{ t('landing.whyTitle') }}
        </h2>
        <div class="grid gap-4 md:grid-cols-3">
          <ShopWhyCard
            number="01"
            :title="t('landing.why.1.title')"
            :body="t('landing.why.1.body')"
          />
          <ShopWhyCard
            number="02"
            :title="t('landing.why.2.title')"
            :body="t('landing.why.2.body')"
          />
          <ShopWhyCard
            number="03"
            :title="t('landing.why.3.title')"
            :body="t('landing.why.3.body')"
          />
        </div>
      </div>
    </section>

    <section id="notes" class="mx-auto max-w-6xl scroll-mt-24 px-4 py-12 md:px-6 md:py-16">
      <div class="mx-auto mb-8 max-w-xl text-center">
        <h2 class="text-2xl font-semibold md:text-3xl">{{ t('landing.notes') }}</h2>
        <p class="mt-2 text-sm text-muted-foreground">{{ t('landing.notesBody') }}</p>
      </div>
      <div class="flex flex-wrap justify-center gap-2">
        <ShopNoteChip
          v-for="note in notes"
          :key="note.key"
          :note-key="note.key"
          :label="t(`landing.noteNames.${note.labelKey}`)"
        />
      </div>
    </section>

    <section id="faq" class="mx-auto max-w-3xl scroll-mt-24 px-4 py-12 md:px-6 md:py-16">
      <h2 class="mb-6 text-center text-2xl font-semibold md:text-3xl">{{ t('landing.faq') }}</h2>
      <Accordion type="single" collapsible class="w-full">
        <ShopFaqItem value="what" :question="t('landing.faqItems.what.q')">
          {{ t('landing.faqItems.what.a') }}
        </ShopFaqItem>
        <ShopFaqItem value="order" :question="t('landing.faqItems.order.q')">
          {{ t('landing.faqItems.order.a') }}
        </ShopFaqItem>
        <ShopFaqItem value="track" :question="t('landing.faqItems.track.q')">
          {{ t('landing.faqItems.track.a') }}
        </ShopFaqItem>
        <ShopFaqItem value="choose" :question="t('landing.faqItems.choose.q')">
          {{ t('landing.faqItems.choose.a') }}
        </ShopFaqItem>
      </Accordion>
    </section>
  </div>
</template>
