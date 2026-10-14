<script setup lang="ts">
/** Figma Product Size=Card 39:2 / Featured 39:10 */
const localePath = useLocalePath()
const { locale } = useI18n()

const props = withDefaults(defineProps<{
  slug: string
  nameFa: string
  nameEn: string
  brand: string
  imageUrl?: string
  priceLabel?: string
  unavailable?: boolean
  size?: 'card' | 'featured'
}>(), {
  size: 'card',
})

const displayName = computed(() => (locale.value === 'fa' ? props.nameFa : props.nameEn))
</script>

<template>
  <NuxtLink
    :to="localePath(`/perfume/${slug}`)"
    class="group block overflow-hidden rounded-lg bg-card text-start"
    :class="size === 'featured' ? 'w-full max-w-[420px]' : 'w-full max-w-[280px]'"
  >
    <div
      class="relative overflow-hidden bg-muted"
      :class="size === 'featured' ? 'aspect-[420/320]' : 'aspect-square'"
    >
      <NuxtImg
        v-if="imageUrl"
        :src="imageUrl"
        :alt="displayName"
        class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
        sizes="280px md:420px"
      />
      <div v-else class="flex h-full items-center justify-center text-muted-foreground">
        {{ brand }}
      </div>
      <Badge v-if="unavailable" variant="secondary" class="absolute start-3 top-3">
        {{ $t('product.unavailable') }}
      </Badge>
    </div>
    <div class="space-y-1 p-4">
      <p class="text-xs text-muted-foreground">{{ brand }}</p>
      <h3 class="text-sm font-medium text-foreground" :class="size === 'featured' ? 'text-base' : ''">
        {{ displayName }}
      </h3>
      <p v-if="priceLabel && !unavailable" class="text-sm text-foreground">{{ priceLabel }}</p>
    </div>
  </NuxtLink>
</template>
