<script setup lang="ts">
definePageMeta({ middleware: ['auth'] })
const { t } = useI18n()
useSeoMeta({ title: () => t('profile.addresses') })
const addresses = ref([])
</script>

<template>
  <div class="mx-auto max-w-3xl px-4 py-8 md:px-6">
    <h1 class="text-2xl font-semibold">{{ t('profile.addresses') }}</h1>
    <EmptyState class="mt-8" :title="t('profile.emptyAddresses')" />
    <pre v-if="addresses.length" class="hidden">{{ addresses }}</pre>
  </div>
</template>
