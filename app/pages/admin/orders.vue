<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: ['admin-only'] })
const { t } = useI18n()
useSeoMeta({ title: () => t('admin.orders') })
</script>

<template>
  <div>
    <h1 class="text-2xl font-semibold">{{ t('admin.orders') }}</h1>
    <Input class="mt-4 max-w-sm" placeholder="Filter orders (stock shadcn Input)" />
  </div>
</template>
