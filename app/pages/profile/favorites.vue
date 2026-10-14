<script setup lang="ts">
definePageMeta({ middleware: ['auth'] })
const { t } = useI18n()
useSeoMeta({ title: () => t('profile.favorites') })

const { data, refresh } = await useFetch('/api/v1/favorites')
const items = computed(() => data.value?.items ?? [])

async function remove(slug: string) {
  await $fetch(`/api/v1/favorites/${slug}`, { method: 'DELETE' })
  await refresh()
}
</script>

<template>
  <div class="mx-auto max-w-3xl px-4 py-8 md:px-6">
    <h1 class="text-2xl font-semibold">{{ t('profile.favorites') }}</h1>
    <EmptyState v-if="items.length === 0" class="mt-8" :title="t('profile.emptyFavorites')" />
    <ul v-else class="mt-8 space-y-3">
      <li
        v-for="item in items"
        :key="item!.slug"
        class="flex items-center justify-between rounded-lg border border-border p-4"
      >
        <span>{{ item!.nameEn }}</span>
        <Button size="sm" variant="outline" @click="remove(item!.slug)">Remove</Button>
      </li>
    </ul>
  </div>
</template>
