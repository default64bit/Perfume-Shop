<script setup lang="ts">
/** Landing composition — Figma 9:2 */
const { t } = useI18n()
const localePath = useLocalePath()

useSeoMeta({
  title: () => t('brand'),
  description: () => t('landing.heroBody'),
})

const { data: popularData } = await useFetch('/api/v1/products', {
  query: { category: 'popular', sort: 'suggested' },
})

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

const notes = ['cedar', 'bergamot', 'musk', 'rose', 'amber', 'vetiver']
</script>

<template>
  <div>
    <section class="mx-auto grid max-w-6xl gap-8 px-4 py-12 md:grid-cols-2 md:items-center md:px-6 md:py-20">
      <div class="space-y-5">
        <h1 class="max-w-xl text-4xl font-semibold tracking-tight text-foreground md:text-5xl">
          {{ t('landing.heroTitle') }}
        </h1>
        <p class="max-w-lg text-base text-muted-foreground md:text-lg">
          {{ t('landing.heroBody') }}
        </p>
        <Button as-child>
          <NuxtLink :to="localePath('/shop')">{{ t('landing.heroCta') }}</NuxtLink>
        </Button>
      </div>
      <div class="aspect-[4/5] overflow-hidden rounded-lg bg-muted md:aspect-square">
        <div class="flex h-full items-end bg-gradient-to-t from-foreground/20 to-transparent p-6">
          <p class="text-sm text-primary-foreground/90">{{ t('brand') }}</p>
        </div>
      </div>
    </section>

    <section class="mx-auto max-w-6xl px-4 py-12 md:px-6">
      <h2 class="mb-6 text-2xl font-semibold">{{ t('landing.popular') }}</h2>
      <EmptyState
        v-if="popular.length === 0"
        :title="t('empty.products')"
      />
      <div v-else class="flex gap-4 overflow-x-auto pb-2 md:grid md:grid-cols-3 md:overflow-visible">
        <ProductCard
          v-for="item in popular"
          :key="item.slug"
          v-bind="item"
          size="card"
          class="min-w-[240px] shrink-0 md:min-w-0"
        />
      </div>
    </section>

    <section class="bg-muted/50 py-12">
      <div class="mx-auto max-w-6xl px-4 md:px-6">
        <h2 class="mb-6 text-2xl font-semibold">{{ t('landing.whyTitle') }}</h2>
        <div class="grid gap-4 md:grid-cols-3">
          <WhyCard
            number="01"
            :title="t('landing.why.1.title')"
            :body="t('landing.why.1.body')"
          />
          <WhyCard
            number="02"
            :title="t('landing.why.2.title')"
            :body="t('landing.why.2.body')"
          />
          <WhyCard
            number="03"
            :title="t('landing.why.3.title')"
            :body="t('landing.why.3.body')"
          />
        </div>
      </div>
    </section>

    <section class="mx-auto max-w-6xl px-4 py-12 md:px-6">
      <h2 class="mb-6 text-2xl font-semibold">{{ t('landing.notes') }}</h2>
      <div class="flex flex-wrap gap-2">
        <NoteChip v-for="note in notes" :key="note" :label="note" />
      </div>
    </section>

    <section class="mx-auto max-w-3xl px-4 py-12 md:px-6">
      <h2 class="mb-6 text-2xl font-semibold">{{ t('landing.faq') }}</h2>
      <Accordion type="single" collapsible class="w-full">
        <FaqItem value="what" :question="t('landing.faqItems.what.q')">
          {{ t('landing.faqItems.what.a') }}
        </FaqItem>
        <FaqItem value="order" :question="t('landing.faqItems.order.q')">
          {{ t('landing.faqItems.order.a') }}
        </FaqItem>
        <FaqItem value="track" :question="t('landing.faqItems.track.q')">
          {{ t('landing.faqItems.track.a') }}
        </FaqItem>
        <FaqItem value="choose" :question="t('landing.faqItems.choose.q')">
          {{ t('landing.faqItems.choose.a') }}
        </FaqItem>
      </Accordion>
    </section>
  </div>
</template>
