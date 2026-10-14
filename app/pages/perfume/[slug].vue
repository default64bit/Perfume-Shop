<script setup lang="ts">
const route = useRoute()
const { t, locale } = useI18n()
const { loggedIn } = useUserSession()
const { addLine } = useCart()
const loginOpen = useState('login-open', () => false)

const slug = computed(() => String(route.params.slug))

const { data: perfume } = await useFetch(() => `/api/v1/products?slug=${slug.value}`, {
  key: () => `perfume-${slug.value}`,
  transform: (p: any) => p,
})

const { data: reviewData, refresh: refreshReviews } = await useFetch(() => `/api/v1/reviews?perfumeSlug=${slug.value}`, {
  key: () => `reviews-${slug.value}`,
})

const ranking = ref(5)
const text = ref('')

useSeoMeta({
  title: () => (locale.value === 'fa' ? perfume.value?.nameFa : perfume.value?.nameEn) || slug.value,
  description: () => perfume.value?.description,
})

useSchemaOrg([
  defineProduct({
    name: () => perfume.value?.nameEn || slug.value,
    description: () => perfume.value?.description,
    offers: {
      price: () => perfume.value?.prices?.[50] ?? 0,
      priceCurrency: 'IRR',
      availability: () => perfume.value?.unavailable ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
    },
  }),
])

const average = computed(() => reviewData.value?.average)
const reviews = computed(() => reviewData.value?.reviews ?? [])
const filledStars = computed(() => (average.value == null ? 0 : Math.round(average.value)))

async function onAdd() {
  if (!perfume.value || perfume.value.unavailable) return
  try {
    await $fetch('/api/v1/cart/add', {
      method: 'POST',
      body: { perfumeId: perfume.value.slug, bottleSizeMl: 50, quantity: 1 },
    })
    addLine({
      perfumeId: perfume.value.slug,
      name: locale.value === 'fa' ? perfume.value.nameFa : perfume.value.nameEn,
      bottleSizeMl: 50,
    })
  } catch {
    // server rejected (unavailable)
  }
}

async function submitReview() {
  if (!loggedIn.value) {
    loginOpen.value = true
    return
  }
  await $fetch('/api/v1/reviews', {
    method: 'POST',
    body: { perfumeSlug: slug.value, ranking: ranking.value, text: text.value },
  })
  text.value = ''
  await refreshReviews()
}
</script>

<template>
  <div v-if="perfume" class="mx-auto max-w-6xl px-4 py-8 md:px-6">
    <ShopProduct
      :name-fa="perfume.nameFa"
      :name-en="perfume.nameEn"
      :brand="perfume.brand"
      :description="perfume.description"
      :price-label="`${(perfume.prices?.[50] ?? 0).toLocaleString()} Toman`"
      :unavailable="perfume.unavailable"
      :image-url="perfume.imageUrl"
      @add-to-cart="onAdd"
    />

    <section class="mt-12 space-y-4">
      <div class="flex items-center gap-2" aria-label="Average ranking">
        <span
          v-for="n in 5"
          :key="n"
          class="text-lg"
          :class="average == null ? 'text-border' : n <= filledStars ? 'text-foreground' : 'text-border'"
        >★</span>
        <span v-if="average != null" class="text-sm text-muted-foreground">{{ average.toFixed(1) }}</span>
      </div>

      <EmptyState
        v-if="reviews.length === 0"
        :title="t('empty.reviews')"
      />

      <ul v-else class="space-y-4">
        <li
          v-for="review in reviews"
          :key="review.id"
          class="rounded-lg border border-border bg-card p-4"
        >
          <div class="flex items-center gap-2">
            <span v-for="n in 5" :key="n" :class="n <= review.ranking ? 'text-foreground' : 'text-border'">★</span>
            <Badge v-if="review.buyer" variant="secondary">Buyer</Badge>
          </div>
          <p class="mt-2 text-sm text-muted-foreground">{{ review.text }}</p>
        </li>
      </ul>

      <ReviewForm
        v-model:ranking="ranking"
        v-model:text="text"
        :requires-login="!loggedIn"
        :waiting="!!reviewData?.pendingForAuthor"
        @login="loginOpen = true"
        @submit="submitReview"
      />
    </section>
  </div>
</template>
