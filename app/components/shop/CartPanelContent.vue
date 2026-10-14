<script setup lang="ts">
/** Shared cart body for Popover (desktop) and Drawer (mobile) */
const { t } = useI18n()
const localePath = useLocalePath()
const { lines, hydrated } = useCart()

const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <div>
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
      <NuxtLink :to="localePath('/cart')" @click="emit('close')">
        {{ t('cart.title') }}
      </NuxtLink>
    </Button>
  </div>
</template>
