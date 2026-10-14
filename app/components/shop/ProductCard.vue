<script setup lang="ts">
/** Figma Product Size=Card 39:2 / Featured 39:10 — Card surface */
import { Heart } from 'lucide-vue-next'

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
  <Card
    class="group overflow-hidden border-0 shadow-none transition-shadow hover:shadow-sm"
    :class="size === 'featured' ? 'h-full' : ''"
  >
    <NuxtLink :to="localePath(`/perfume/${slug}`)" class="block text-start">
      <div
        class="relative overflow-hidden bg-muted"
        :class="size === 'featured' ? 'aspect-[4/5] md:aspect-[5/6]' : 'aspect-square'"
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
        <span
          class="absolute end-3 top-3 inline-flex h-8 w-8 items-center justify-center rounded-full bg-card/90 text-muted-foreground"
          aria-hidden="true"
        >
          <Heart class="h-4 w-4" />
        </span>
      </div>
      <CardContent class="space-y-1 p-4">
        <h3
          class="font-medium text-foreground"
          :class="size === 'featured' ? 'text-base md:text-lg' : 'text-sm'"
        >
          {{ displayName }}
        </h3>
        <p v-if="priceLabel && !unavailable" class="text-sm text-muted-foreground">
          {{ priceLabel }}
        </p>
      </CardContent>
    </NuxtLink>
  </Card>
</template>
