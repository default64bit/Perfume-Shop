<script setup lang="ts">
/** Figma Cart dropdown 40:25 */
const { t } = useI18n()
const localePath = useLocalePath()
const { lines, hydrated } = useCart()

const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <div v-if="open" class="absolute end-0 top-full z-50 mt-2 w-80 rounded-lg border border-border bg-card p-4 shadow-lg">
    <p class="text-sm font-medium">{{ t('cart.title') }}</p>
    <EmptyState
      v-if="hydrated && lines.length === 0"
      class="mt-3 py-8"
      :title="t('cart.emptyTitle')"
    />
    <ul v-else class="mt-3 max-h-64 space-y-2 overflow-y-auto">
      <li
        v-for="line in lines"
        :key="`${line.perfumeId}-${line.bottleSizeMl}`"
        class="flex justify-between text-sm"
      >
        <span>{{ line.name }} · {{ line.bottleSizeMl }}ml</span>
        <span>×{{ line.quantity }}</span>
      </li>
    </ul>
    <Button as-child class="mt-4 w-full" size="sm">
      <NuxtLink :to="localePath('/cart')" @click="open = false">{{ t('cart.title') }}</NuxtLink>
    </Button>
  </div>
</template>
