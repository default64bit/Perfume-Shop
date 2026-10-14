<script setup lang="ts">
/** Figma Shop product 61:87 — Desktop/Compact × Available/Unavailable */
const { locale, t } = useI18n()

const props = withDefaults(defineProps<{
  nameFa: string
  nameEn: string
  brand: string
  description?: string
  imageUrl?: string
  unavailable?: boolean
  compact?: boolean
  priceLabel?: string
}>(), {
  compact: false,
})

const emit = defineEmits<{ addToCart: [] }>()

const displayName = computed(() => (locale.value === 'fa' ? props.nameFa : props.nameEn))
</script>

<template>
  <article
    class="grid gap-6"
    :class="compact ? 'grid-cols-1' : 'md:grid-cols-2'"
  >
    <div class="overflow-hidden rounded-lg bg-muted" :class="compact ? 'aspect-square' : 'aspect-[4/5]'">
      <img v-if="imageUrl" :src="imageUrl" :alt="displayName" class="h-full w-full object-cover">
    </div>
    <div class="flex flex-col gap-4">
      <div>
        <p class="text-sm text-muted-foreground">{{ brand }}</p>
        <h1 class="mt-1 text-2xl font-semibold tracking-tight md:text-3xl">{{ displayName }}</h1>
      </div>
      <Badge v-if="unavailable" variant="secondary">{{ t('product.unavailable') }}</Badge>
      <p v-else-if="priceLabel" class="text-lg">{{ priceLabel }}</p>
      <p v-if="description" class="text-sm leading-relaxed text-muted-foreground">{{ description }}</p>
      <Button
        class="w-full sm:w-auto"
        :disabled="unavailable"
        @click="emit('addToCart')"
      >
        {{ unavailable ? t('product.unavailable') : t('product.addToCart') }}
      </Button>
    </div>
  </article>
</template>
